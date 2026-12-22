import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { DoctorScheduleService } from '../../doctors/services/doctor-schedule.service';
import { ScheduleConsultationDto } from '../dto/schedule-consultation.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { generateClaimNumber } from '../helpers/claim-number-generator.helper';
import {
  buildConsultationPreloadItem,
  collectConsultationServiceIds,
  createConsultationInitialArtifacts,
} from '../helpers/consultation-artifacts.helper';
import { applyFixedChargesInTx } from '../helpers/eventuality-fixed-charges-tx.helper';
import { assertServiceCoveredForAffiliation } from '../helpers/service-eligibility.helper';
import { ConsultationFairnessService } from './consultation-fairness.service';
import { ServiceFrequencyService } from './service-frequency.service';

@Injectable()
export class EventualityConsultationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly doctorScheduleService: DoctorScheduleService,
    private readonly serviceFrequencyService: ServiceFrequencyService,
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  @Transactional()
  async scheduleConsultation(dto: ScheduleConsultationDto): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const cp = await this.validateActiveAffiliation(em, dto.contractPersonId, dto.personId);
    const doctor = await this.validateDoctorEligible(em, dto.doctorId);

    const fairness = await this.consultationFairnessService.acquireLockAndEvaluate(em, {
      contractPersonId: cp.id,
      doctor,
      scheduledAt: dto.scheduledAt,
      bookingChannel: dto.bookingChannel,
      isMedicalFollowUp: dto.isMedicalFollowUp,
      parentEventualityId: dto.parentEventualityId,
      serviceRequestIds: dto.serviceRequestIds,
      overrideFairness: dto.overrideFairness,
      fairnessOverrideReason: dto.fairnessOverrideReason,
    });

    await this.validateDoctorSlot(doctor, dto.scheduledAt);
    const period = await this.coveragePeriodService.getOrCreateActivePeriod(cp.id, em);
    const isInternalStaff = Boolean((cp.contract as { isInternalStaff?: boolean }).isInternalStaff);
    if (!isInternalStaff && Number(period.remainingCoverage) <= 0) {
      throw new InvalidDomainOperationException(
        'El afiliado no posee cobertura disponible en su período anual vigente ($0.00 restante).',
      );
    }

    const effectivePlan = cp.plan ?? cp.person?.plan;
    const appliedFactor = effectivePlan?.profitFactor
      ? Number(effectivePlan.profitFactor)
      : await this.consultationFairnessService.getDefaultServicePriceFactor();
    const { estimatedCost, lockedAmount, preloadItem, primaryServiceId, overrideNote } =
      await this.resolveCostAndLock(
        em,
        dto,
        cp,
        doctor,
        appliedFactor,
        period.id,
        Number(period.remainingCoverage),
        isInternalStaff,
      );

    const { claimNumber } = await generateClaimNumber(em);
    const baseNote = dto.notes || `Consulta de ${doctor.specialty}`;
    const saved = await em.getRepository(Eventuality).save(
      em.getRepository(Eventuality).create({
        claimNumber,
        type: EventualityType.CONSULTATION,
        status: EventualityStatus.SCHEDULED,
        requiresApproval: false,
        personId: cp.person.id,
        contractPersonId: cp.id,
        coveragePeriodId: period.id,
        doctorId: doctor.id,
        medicalServiceId: primaryServiceId,
        clinicName: dto.clinicName || `Consultorio Dr(a). ${doctor.firstName} ${doctor.lastName}`,
        admissionDate: new Date(dto.scheduledAt),
        appliedFactor,
        reservedCoverageAmount: lockedAmount,
        totalCost: estimatedCost,
        totalCoverageDeducted: lockedAmount,
        notes: overrideNote ? `${baseNote}\n${overrideNote}` : baseNote,
        parentEventualityId: dto.parentEventualityId ?? null,
        bookingPool: fairness.bookingPool,
        priorityTier: fairness.priorityTier,
        bookingChannel: fairness.bookingChannel,
        fairnessOverrideReason: fairness.overrideApplied
          ? (dto.fairnessOverrideReason?.trim() ?? null)
          : null,
        isMedicalFollowUp: fairness.isMedicalFollowUp,
      }),
    );

    await createConsultationInitialArtifacts(em, saved, doctor, dto, preloadItem);
    await applyFixedChargesInTx(em, {
      eventuality: saved,
      coveragePeriodService: this.coveragePeriodService,
      lockCoverage: true,
    });
    saved.person = cp.person;
    saved.contractPerson = cp;
    saved.coveragePeriod = period;
    saved.doctor = doctor;
    return saved;
  }

  private async validateActiveAffiliation(em: EntityManager, cpId: string, personId: string) {
    const cp = await em.getRepository(ContractPerson).findOne({
      where: { id: cpId },
      relations: { contract: true, plan: true, person: { plan: true } },
    });
    if (!cp) throw new EntityNotFoundException('Afiliación contractual', cpId);
    if (cp.person?.id !== personId) {
      throw new InvalidDomainOperationException(
        'La afiliación contractual no corresponde a la persona indicada.',
      );
    }
    if (!cp.contract || cp.contract.status !== ContractStatus.ACTIVE) {
      throw new InvalidDomainOperationException('El contrato no se encuentra activo.');
    }
    return cp;
  }

  private async validateDoctorEligible(em: EntityManager, doctorId: string): Promise<Doctor> {
    const doctor = await em.getRepository(Doctor).findOne({ where: { id: doctorId } });
    if (!doctor || !doctor.isActive) throw new EntityNotFoundException('Médico activo', doctorId);
    if (doctor.isMedicalAuditor) {
      throw new InvalidDomainOperationException(
        'No se pueden agendar consultas a un médico con perfil de auditor.',
      );
    }
    if (doctor.canScheduleConsultations === false) {
      throw new InvalidDomainOperationException(
        'El médico seleccionado no está habilitado para agendar citas programadas.',
      );
    }
    return doctor;
  }

  private async validateDoctorSlot(doctor: Doctor, scheduledAt: string): Promise<void> {
    const check = await this.doctorScheduleService.validateSlotForDoctor({
      doctor,
      scheduledAt,
    });
    if (!check.valid) {
      throw new InvalidDomainOperationException(check.reason || 'Turno no disponible.');
    }
  }

  private async resolveCostAndLock(
    em: EntityManager,
    dto: ScheduleConsultationDto,
    cp: ContractPerson,
    doctor: Doctor,
    appliedFactor: number,
    periodId: string,
    remainingCoverage: number,
    isInternalStaff: boolean,
  ) {
    const srvId = dto.medicalServiceId || doctor.defaultMedicalServiceId || null;
    const srv = srvId ? await assertServiceCoveredForAffiliation(em, cp, srvId) : null;
    const allServiceIds = await collectConsultationServiceIds(em, cp, srvId, dto.serviceRequestIds);

    const { overrideNote } = await this.serviceFrequencyService.assertWithinFrequencyLimit({
      em,
      contractPerson: cp,
      coveragePeriodId: periodId,
      eventualityType: EventualityType.CONSULTATION,
      medicalServiceIds: allServiceIds,
      overrideFrequencyLimit: dto.overrideFrequencyLimit,
      frequencyOverrideReason: dto.frequencyOverrideReason,
    });

    const estimatedCost =
      dto.estimatedCost !== undefined
        ? Number(dto.estimatedCost)
        : srv && Number(srv.cost) > 0
          ? Number(srv.cost)
          : 0;
    const projectedLocked = Number((estimatedCost * appliedFactor).toFixed(2));
    let lockedAmount = projectedLocked;
    if (projectedLocked > 0) {
      if (isInternalStaff && remainingCoverage < projectedLocked) {
        lockedAmount = 0;
      } else {
        if (remainingCoverage < projectedLocked) {
          throw new InvalidDomainOperationException(
            'Saldo insuficiente en la póliza del afiliado.',
          );
        }
        await this.coveragePeriodService.lockCoverageAmount(periodId, projectedLocked, em);
      }
    }
    const preloadItem = buildConsultationPreloadItem(
      srv,
      estimatedCost,
      lockedAmount,
      doctor.specialty,
    );
    return { estimatedCost, lockedAmount, preloadItem, primaryServiceId: srvId, overrideNote };
  }
}
