import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DataSource, EntityManager } from 'typeorm';
import { getContextUser } from '../../common/context/request-context';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { DoctorScheduleService } from '../../doctors/services/doctor-schedule.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { User } from '../../users/entities/user.entity';
import {
  type ConsultationAvailabilityDay,
  type ConsultationAvailabilityResponse,
  type ConsultationFairnessStatusResponse,
  GetConsultationAvailabilityDto,
} from '../dto/consultation-fairness.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { BookingChannel } from '../enums/consultation-fairness.enum';
import { EventualityType } from '../enums/eventuality.enum';
import {
  DEFAULT_FAIRNESS_CONFIG,
  evaluateFairnessBooking,
} from '../helpers/appointment-fairness.helper';
import {
  buildFairnessStatusResponse,
  isSlotInDoctorReservedBlock,
  mapFairnessDayAvailability,
} from '../helpers/consultation-availability-fairness.helper';
import type {
  AcquireFairnessLockInput,
  AffiliateConsultationRecord,
  FairnessConfig,
  FairnessLockEvaluationResult,
} from '../interfaces/consultation-fairness.interface';

@Injectable()
export class ConsultationFairnessService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly doctorScheduleService: DoctorScheduleService,
  ) {}

  async getDefaultServicePriceFactor(): Promise<number> {
    return this.systemSettingsService.getNumeric('DEFAULT_SERVICE_PRICE_FACTOR', 2.0);
  }

  async loadFairnessConfig(): Promise<FairnessConfig> {
    const d = DEFAULT_FAIRNESS_CONFIG;
    const s = this.systemSettingsService;
    const [enabledRaw, win, low, med, hLow, hMed, hHigh, cap, future, pct, rel] = await Promise.all(
      [
        s.get('CONSULTATION_FAIRNESS_ENABLED', String(d.enabled)),
        s.getNumeric('CONSULTATION_FAIRNESS_WINDOW_DAYS', d.windowDays),
        s.getNumeric('CONSULTATION_FAIRNESS_LOW_MAX_COUNT', d.lowMaxCount),
        s.getNumeric('CONSULTATION_FAIRNESS_MEDIUM_MAX_COUNT', d.mediumMaxCount),
        s.getNumeric('CONSULTATION_FAIRNESS_HORIZON_LOW_DAYS', d.horizonLowDays),
        s.getNumeric('CONSULTATION_FAIRNESS_HORIZON_MEDIUM_DAYS', d.horizonMediumDays),
        s.getNumeric('CONSULTATION_FAIRNESS_HORIZON_HIGH_DAYS', d.horizonHighDays),
        s.getNumeric('CONSULTATION_FAIRNESS_MONTHLY_CAP', d.monthlyCap),
        s.getNumeric('CONSULTATION_FAIRNESS_MAX_ACTIVE_FUTURE', d.maxActiveFuture),
        s.getNumeric('CONSULTATION_FAIRNESS_RESERVED_PCT', d.reservedPct),
        s.getNumeric('CONSULTATION_FAIRNESS_RELEASE_HOURS', d.releaseHours),
      ],
    );
    return {
      enabled: enabledRaw.trim().toLowerCase() !== 'false',
      windowDays: win,
      lowMaxCount: low,
      mediumMaxCount: med,
      horizonLowDays: hLow,
      horizonMediumDays: hMed,
      horizonHighDays: hHigh,
      monthlyCap: cap,
      maxActiveFuture: future,
      reservedPct: pct,
      releaseHours: rel,
    };
  }

  async getFairnessStatus(
    contractPersonId: string,
    excludeEventualityId?: string,
  ): Promise<ConsultationFairnessStatusResponse> {
    const em = this.dataSource.manager;
    const cp = await em.getRepository(ContractPerson).findOne({ where: { id: contractPersonId } });
    if (!cp) throw new EntityNotFoundException('Afiliación contractual', contractPersonId);
    const [config, history] = await Promise.all([
      this.loadFairnessConfig(),
      this.fetchAffiliateHistory(em, contractPersonId, excludeEventualityId),
    ]);
    return buildFairnessStatusResponse(contractPersonId, history, config, new Date());
  }

  async getEligibleAvailability(
    query: GetConsultationAvailabilityDto,
  ): Promise<ConsultationAvailabilityResponse> {
    const em = this.dataSource.manager;
    const cp = await em
      .getRepository(ContractPerson)
      .findOne({ where: { id: query.contractPersonId } });
    if (!cp) throw new EntityNotFoundException('Afiliación contractual', query.contractPersonId);

    const now = new Date();
    const [config, history, summary] = await Promise.all([
      this.loadFairnessConfig(),
      this.fetchAffiliateHistory(em, query.contractPersonId, query.excludeEventualityId),
      this.doctorScheduleService.getDoctorAvailability(
        query.doctorId,
        query.startDate,
        query.endDate,
        query.excludeEventualityId,
      ),
    ]);
    const fairnessStatus = buildFairnessStatusResponse(
      query.contractPersonId,
      history,
      config,
      now,
    );
    const isFollowUp = Boolean(query.isMedicalFollowUp);
    let candidateNextOpening: string | null = fairnessStatus.nextOpeningDate;
    let eligibleSlotsCount = 0;

    const days: ConsultationAvailabilityDay[] = summary.days.map((day) => {
      const mapped = mapFairnessDayAvailability(day, fairnessStatus, config, isFollowUp, now);
      eligibleSlotsCount += mapped.eligibleCount;
      if (!candidateNextOpening && mapped.earliestReleaseDate) {
        candidateNextOpening = mapped.earliestReleaseDate;
      }
      return mapped.day;
    });

    return {
      doctorId: query.doctorId,
      contractPersonId: query.contractPersonId,
      consultationDurationMinutes: summary.consultationDurationMinutes,
      fairnessStatus,
      eligibleSlotsCount,
      nextOpeningDate: eligibleSlotsCount === 0 ? candidateNextOpening : null,
      days,
    };
  }

  /**
   * Adquiere lock transaccional por médico + día en Caracas y valida reglas de Fairness.
   */
  async acquireLockAndEvaluate(
    em: EntityManager,
    input: AcquireFairnessLockInput,
  ): Promise<FairnessLockEvaluationResult> {
    const dt = DateTime.fromISO(input.scheduledAt, { zone: CARACAS_ZONE }).setZone(CARACAS_ZONE);
    const dateStr = dt.isValid
      ? dt.toFormat('yyyy-MM-dd')
      : DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
    await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${input.doctor.id}:${dateStr}`]);

    const bookingChannel = input.bookingChannel ?? BookingChannel.BACKOFFICE;
    const isMedicalFollowUp = Boolean(
      input.isMedicalFollowUp ||
      input.parentEventualityId ||
      (input.serviceRequestIds && input.serviceRequestIds.length > 0),
    );
    const [config, history] = await Promise.all([
      this.loadFairnessConfig(),
      this.fetchAffiliateHistory(em, input.contractPersonId, input.excludeEventualityId),
    ]);
    const slotInReservedBlock = isSlotInDoctorReservedBlock(
      input.doctor,
      dateStr,
      dt.isValid ? dt.toFormat('HH:mm') : '',
      config.reservedPct,
    );
    const hasOverridePermission = input.overrideFairness
      ? await this.hasOverridePermission(em)
      : false;

    const evaluation = evaluateFairnessBooking({
      history,
      now: new Date(),
      scheduledAt: input.scheduledAt,
      slotInReservedBlock,
      bookingChannel,
      isMedicalFollowUp,
      overrideFairness: input.overrideFairness,
      fairnessOverrideReason: input.fairnessOverrideReason,
      hasOverridePermission,
      config,
    });

    if (!evaluation.allowed) {
      if (evaluation.isPermissionError) throw new UnauthorizedDomainException(evaluation.reason);
      throw new InvalidDomainOperationException(
        evaluation.reason || 'Reserva bloqueada por reglas de reparto justo.',
        ErrorCode.INVALID_DOMAIN_OPERATION,
        { nextOpeningDate: evaluation.nextOpeningDate, priorityTier: evaluation.priorityTier },
      );
    }
    return { ...evaluation, bookingChannel, isMedicalFollowUp };
  }

  private async fetchAffiliateHistory(
    em: EntityManager,
    contractPersonId: string,
    excludeEventualityId?: string,
  ): Promise<AffiliateConsultationRecord[]> {
    const rows = await em.getRepository(Eventuality).find({
      where: { contractPersonId, type: EventualityType.CONSULTATION },
      select: ['id', 'admissionDate', 'status', 'isMedicalFollowUp'],
    });
    return rows
      .filter((r) => !excludeEventualityId || r.id !== excludeEventualityId)
      .map((r) => ({
        admissionDate: r.admissionDate ?? null,
        status: r.status,
        isMedicalFollowUp: r.isMedicalFollowUp ?? false,
      }));
  }

  private async hasOverridePermission(em: EntityManager): Promise<boolean> {
    const ctxUser = getContextUser();
    if (!ctxUser?.userId) return false;
    const user = await em.getRepository(User).findOne({
      where: { id: ctxUser.userId },
      relations: { role: { permissions: true } },
    });
    return (user?.role?.permissions?.map((p) => p.name) ?? []).includes(
      'consultations:override-fairness',
    );
  }
}
