import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { CreateFromRequestsDto } from '../dto/create-from-requests.dto';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { EventualityServiceRequest } from '../entities/eventuality-service-request.entity';
import {
  buildGeneralHospitalizationDto,
  buildRequestsHospitalizationDto,
  buildStudyPreloadSpecs,
  validatePendingRequestsGroup,
} from '../helpers/eventuality-study.helper';
import {
  createDerivedStudyOrChildEventualityInTx,
  saveGeneralEventualityInTx,
} from '../helpers/eventuality-study-linking.helper';
import {
  collectGeneralStudyServiceIds,
  loadActiveStudyAffiliation,
  loadAndValidateLinkedStudyRequests,
  savePreloadedStudyDetails,
  validateStudyServicesAndFrequency,
} from '../helpers/eventuality-study-persistence.helper';
import { applyFixedChargesInTx } from '../helpers/eventuality-fixed-charges-tx.helper';
import { EventualityHospitalizationService } from './eventuality-hospitalization.service';
import { ServiceFrequencyService } from './service-frequency.service';

export interface CreateLinkedStudyParams {
  readonly personId: string;
  readonly contractPersonId: string;
  readonly parentEventualityId: string;
  readonly medicalServiceIds?: readonly string[];
  readonly serviceRequestIds?: readonly string[];
  readonly clinicName?: string;
  readonly notes?: string;
  readonly admissionDate?: string;
  readonly overrideFrequencyLimit?: boolean;
  readonly frequencyOverrideReason?: string;
}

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
    const ctx = await loadActiveStudyAffiliation(
      em,
      this.coveragePeriodService,
      this.systemSettingsService,
      dto.personId,
      dto.contractPersonId,
    );
    const rawSrvIds = await collectGeneralStudyServiceIds(em, dto);
    const { validatedServices, overrideNote } = await validateStudyServicesAndFrequency(
      em,
      this.serviceFrequencyService,
      {
        cp: ctx.cp,
        coveragePeriodId: ctx.period.id,
        eventualityType: dto.type,
        serviceIds: rawSrvIds,
        overrideFrequencyLimit: dto.overrideFrequencyLimit,
        frequencyOverrideReason: dto.frequencyOverrideReason,
      },
    );

    const saved = await saveGeneralEventualityInTx(
      em,
      this.coveragePeriodService,
      dto,
      ctx,
      validatedServices,
      overrideNote,
    );

    if (dto.type === EventualityType.STUDY && validatedServices.length > 0) {
      const srvById = new Map(validatedServices.map((s) => [s.id, s]));
      await savePreloadedStudyDetails(
        em,
        saved.id,
        buildStudyPreloadSpecs([], srvById, validatedServices, ctx.appliedFactor),
      );
    }
    await applyFixedChargesInTx(em, {
      eventuality: saved,
      coveragePeriodService: this.coveragePeriodService,
      lockCoverage: true,
    });
    return saved;
  }

  /**
   * Agrupa órdenes médicas pendientes en una eventualidad derivada (STUDY, CONSULTATION, etc.).
   */
  @Transactional()
  async createFromRequests(dto: CreateFromRequestsDto): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const requests = await em.getRepository(EventualityServiceRequest).find({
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
    const first = requests[0];
    const allSrvIds = [
      ...(dto.medicalServiceIds ?? []),
      ...(dto.medicalServiceId ? [dto.medicalServiceId] : []),
      ...requests.map((r) => r.medicalServiceId).filter((id): id is string => Boolean(id)),
    ];

    return createDerivedStudyOrChildEventualityInTx({
      em,
      coveragePeriodService: this.coveragePeriodService,
      systemSettingsService: this.systemSettingsService,
      serviceFrequencyService: this.serviceFrequencyService,
      personId: first.personId,
      contractPersonId: first.contractPersonId,
      eventualityType: dto.type,
      parentEventualityId: first.eventualityId,
      requests,
      serviceIds: allSrvIds,
      clinicName: dto.clinicName || 'Centro Médico Prestador',
      baseNote: dto.notes || `Derivado de la atención APS #${first.eventualityId}`,
      admissionDate: dto.admissionDate,
      doctorId: dto.doctorId || null,
      explicitPrimaryServiceId: dto.medicalServiceId,
      explicitEstimatedCost: dto.estimatedCost,
      overrideFrequencyLimit: dto.overrideFrequencyLimit,
      frequencyOverrideReason: dto.frequencyOverrideReason,
      strictBalanceCheck: false,
    });
  }

  /**
   * Crea una eventualidad hija `STUDY` vinculada a una consulta padre dentro de la transacción activa.
   */
  @Transactional()
  async createStudyLinkedToConsultation(params: CreateLinkedStudyParams): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const requests = await loadAndValidateLinkedStudyRequests(
      em,
      params.personId,
      params.contractPersonId,
      params.serviceRequestIds,
    );
    const allSrvIds = [
      ...(params.medicalServiceIds ?? []),
      ...requests.map((r) => r.medicalServiceId).filter((id): id is string => Boolean(id)),
    ];

    return createDerivedStudyOrChildEventualityInTx({
      em,
      coveragePeriodService: this.coveragePeriodService,
      systemSettingsService: this.systemSettingsService,
      serviceFrequencyService: this.serviceFrequencyService,
      personId: params.personId,
      contractPersonId: params.contractPersonId,
      eventualityType: EventualityType.STUDY,
      parentEventualityId: params.parentEventualityId,
      requests,
      serviceIds: allSrvIds,
      clinicName: params.clinicName || 'Centro de Diagnóstico / Laboratorio',
      baseNote: params.notes ?? null,
      admissionDate: params.admissionDate,
      doctorId: null,
      overrideFrequencyLimit: params.overrideFrequencyLimit,
      frequencyOverrideReason: params.frequencyOverrideReason,
      strictBalanceCheck: true,
    });
  }
}
