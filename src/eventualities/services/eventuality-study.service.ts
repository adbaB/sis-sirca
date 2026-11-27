import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { Person } from '../../persons/entities/person.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { CreateFromRequestsDto } from '../dto/create-from-requests.dto';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import {
  buildGeneralHospitalizationDto,
  buildRequestsHospitalizationDto,
  buildStudyPreloadSpecs,
  validatePendingRequestsGroup,
} from '../helpers/eventuality-study.helper';
import {
  loadActiveStudyAffiliation,
  persistStudyOrGeneralEventuality,
  savePreloadedStudyDetails,
  validateStudyServicesAndFrequency,
} from '../helpers/eventuality-study-persistence.helper';
import { EventualityHospitalizationService } from './eventuality-hospitalization.service';
import { ServiceFrequencyService } from './service-frequency.service';

@Injectable()
export class EventualityStudyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly hospitalizationService: EventualityHospitalizationService,
    private readonly serviceFrequencyService: ServiceFrequencyService,
  ) {}

  /**
   * Crea una eventualidad general validando cobertura, límites de frecuencia y
   * precargando estudios en hoja de consumo cuando `type === STUDY`.
   */
  @Transactional()
  async createGeneralEventuality(dto: CreateGeneralEventualityDto): Promise<Eventuality> {
    if (dto.type === EventualityType.HOSPITALIZATION) {
      return this.hospitalizationService.requestHospitalization(
        buildGeneralHospitalizationDto(dto),
      );
    }

    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const { person, cp, period, appliedFactor } = await loadActiveStudyAffiliation(
      em,
      this.coveragePeriodService,
      this.systemSettingsService,
      dto.personId,
      dto.contractPersonId,
    );
    const rawSrvIds = await this.collectGeneralServiceIds(em, dto);
    const { validatedServices, overrideNote } = await validateStudyServicesAndFrequency(
      em,
      this.serviceFrequencyService,
      {
        cp,
        coveragePeriodId: period.id,
        eventualityType: dto.type,
        serviceIds: rawSrvIds,
        overrideFrequencyLimit: dto.overrideFrequencyLimit,
        frequencyOverrideReason: dto.frequencyOverrideReason,
      },
    );

    const saved = await this.saveGeneralEventualityRecord(
      em,
      dto,
      { person, cp, period, appliedFactor },
      validatedServices,
      overrideNote,
    );

    if (dto.type === EventualityType.STUDY && validatedServices.length > 0) {
      await savePreloadedStudyDetails(
        em,
        saved.id,
        validatedServices.map((srv) => ({
          medicalServiceId: srv.id,
          itemName: srv.name,
          cost: Number(srv.cost || 0),
          salePrice:
            srv.salePrice !== null && Number(srv.salePrice) > 0
              ? Number(srv.salePrice)
              : Number((Number(srv.cost || 0) * appliedFactor).toFixed(2)),
        })),
      );
    }
    return saved;
  }

  /**
   * Agrupa órdenes médicas pendientes en una eventualidad derivada (STUDY, CONSULTATION, etc.).
   */
  @Transactional()
  async createFromRequests(dto: CreateFromRequestsDto): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const srRepo = em.getRepository(EventualityServiceRequest);
    const requests = await srRepo.find({
      where: dto.requestIds.map((id) => ({ id })),
      relations: ['medicalService'],
    });
    if (requests.length === 0) {
      throw new EntityNotFoundException('Solicitudes de servicio', dto.requestIds.join(','));
    }
    if (dto.type === EventualityType.HOSPITALIZATION) {
      return this.hospitalizationService.requestHospitalization(
        buildRequestsHospitalizationDto(requests[0], dto),
      );
    }

    validatePendingRequestsGroup(requests, dto.type);
    return this.createChildEventualityFromRequests(em, requests, dto);
  }

  private async collectGeneralServiceIds(em: EntityManager, dto: CreateGeneralEventualityDto) {
    const rawSrvIds = [
      ...(dto.medicalServiceIds ?? []),
      ...(dto.medicalServiceId ? [dto.medicalServiceId] : []),
    ];
    if (rawSrvIds.length === 0 && dto.type !== EventualityType.EMERGENCY && dto.doctorId) {
      const doctor = await em.getRepository(Doctor).findOne({ where: { id: dto.doctorId } });
      if (doctor?.defaultMedicalServiceId) rawSrvIds.push(doctor.defaultMedicalServiceId);
    }
    return rawSrvIds;
  }

  private async saveGeneralEventualityRecord(
    em: EntityManager,
    dto: CreateGeneralEventualityDto,
    ctx: {
      person: Person;
      cp: ContractPerson;
      period: { id: string; remainingCoverage: number };
      appliedFactor: number;
    },
    validatedServices: Array<{ id: string; cost: number }>,
    overrideNote: string | null,
  ): Promise<Eventuality> {
    const estimatedCost =
      dto.estimatedCost !== undefined
        ? Number(dto.estimatedCost)
        : validatedServices.reduce((sum, srv) => sum + Number(srv.cost || 0), 0);
    const initialStatus =
      dto.type === EventualityType.APS
        ? EventualityStatus.DOCTOR_QUEUE
        : dto.type === EventualityType.EMERGENCY
          ? EventualityStatus.CLINIC_PROCESS
          : EventualityStatus.SCHEDULED;

    return persistStudyOrGeneralEventuality(em, this.coveragePeriodService, {
      type: dto.type,
      status: initialStatus,
      personId: ctx.person.id,
      contractPersonId: ctx.cp.id,
      coveragePeriodId: ctx.period.id,
      remainingCoverage: Number(ctx.period.remainingCoverage),
      clinicName: dto.clinicName || 'Centro Médico Prestador',
      admissionDate: dto.admissionDate ? new Date(dto.admissionDate) : new Date(),
      appliedFactor: ctx.appliedFactor,
      estimatedCost,
      notes: [dto.notes, overrideNote].filter(Boolean).join('\n') || null,
      parentEventualityId: dto.parentEventualityId || null,
      doctorId: dto.doctorId || null,
      medicalServiceId: validatedServices[0]?.id ?? dto.medicalServiceId ?? null,
      strictBalanceCheck: true,
    });
  }

  private async createChildEventualityFromRequests(
    em: EntityManager,
    requests: EventualityServiceRequest[],
    dto: CreateFromRequestsDto,
  ): Promise<Eventuality> {
    const first = requests[0];
    const { person, cp, period, appliedFactor } = await loadActiveStudyAffiliation(
      em,
      this.coveragePeriodService,
      this.systemSettingsService,
      first.personId,
      first.contractPersonId,
    );
    const allSrvIds = [
      ...(dto.medicalServiceIds ?? []),
      ...(dto.medicalServiceId ? [dto.medicalServiceId] : []),
      ...requests.map((r) => r.medicalServiceId).filter((id): id is string => Boolean(id)),
    ];
    const { validatedServices, overrideNote } = await validateStudyServicesAndFrequency(
      em,
      this.serviceFrequencyService,
      {
        cp,
        coveragePeriodId: period.id,
        eventualityType: dto.type,
        serviceIds: allSrvIds,
        overrideFrequencyLimit: dto.overrideFrequencyLimit,
        frequencyOverrideReason: dto.frequencyOverrideReason,
      },
    );

    const srvById = new Map(validatedServices.map((s) => [s.id, s]));
    const preloadSpecs = buildStudyPreloadSpecs(
      requests,
      srvById,
      dto.medicalServiceId ? (srvById.get(dto.medicalServiceId) ?? null) : null,
      appliedFactor,
    );
    const estimatedCost =
      dto.estimatedCost !== undefined
        ? Number(dto.estimatedCost)
        : preloadSpecs.reduce((sum, s) => sum + s.cost, 0);
    const baseNote = dto.notes || `Derivado de la atención APS #${first.eventualityId}`;

    const savedChild = await persistStudyOrGeneralEventuality(em, this.coveragePeriodService, {
      type: dto.type,
      status: EventualityStatus.SCHEDULED,
      personId: person.id,
      contractPersonId: cp.id,
      coveragePeriodId: period.id,
      remainingCoverage: Number(period.remainingCoverage),
      clinicName: dto.clinicName || 'Centro Médico Prestador',
      admissionDate: dto.admissionDate ? new Date(dto.admissionDate) : new Date(),
      appliedFactor,
      estimatedCost,
      notes: overrideNote ? `${baseNote}\n${overrideNote}` : baseNote,
      parentEventualityId: first.eventualityId,
      doctorId: dto.doctorId || null,
      medicalServiceId:
        dto.medicalServiceId ??
        preloadSpecs.find((s) => s.medicalServiceId)?.medicalServiceId ??
        null,
      strictBalanceCheck: false,
    });

    await savePreloadedStudyDetails(em, savedChild.id, preloadSpecs);
    const now = new Date();
    for (const req of requests) {
      req.status = ServiceRequestStatus.CONVERTED;
      req.childEventualityId = savedChild.id;
      req.convertedAt = now;
    }
    await em.getRepository(EventualityServiceRequest).save(requests);

    savedChild.person = person;
    savedChild.contractPerson = cp;
    savedChild.coveragePeriod = period;
    return savedChild;
  }
}
