import { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Person } from '../../persons/entities/person.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { EventualityServiceRequest } from '../entities/eventuality-service-request.entity';
import { ServiceFrequencyService } from '../services/service-frequency.service';
import { buildStudyPreloadSpecs } from './eventuality-study.helper';
import { applyFixedChargesInTx } from './eventuality-fixed-charges-tx.helper';
import {
  loadActiveStudyAffiliation,
  markStudyRequestsConvertedInTx,
  persistStudyOrGeneralEventuality,
  savePreloadedStudyDetails,
  validateStudyServicesAndFrequency,
} from './eventuality-study-persistence.helper';

export interface DerivedEventualityInput {
  readonly em: EntityManager;
  readonly coveragePeriodService: CoveragePeriodService;
  readonly systemSettingsService: SystemSettingsService;
  readonly serviceFrequencyService: ServiceFrequencyService;
  readonly personId: string;
  readonly contractPersonId: string;
  readonly eventualityType: EventualityType;
  readonly parentEventualityId: string;
  readonly requests: EventualityServiceRequest[];
  readonly serviceIds: readonly string[];
  readonly clinicName: string;
  readonly baseNote: string | null;
  readonly admissionDate?: string;
  readonly doctorId: string | null;
  readonly explicitPrimaryServiceId?: string | null;
  readonly explicitEstimatedCost?: number;
  readonly overrideFrequencyLimit?: boolean;
  readonly frequencyOverrideReason?: string;
  readonly strictBalanceCheck: boolean;
}

export async function saveGeneralEventualityInTx(
  em: EntityManager,
  coveragePeriodService: CoveragePeriodService,
  dto: CreateGeneralEventualityDto,
  ctx: {
    person: Person;
    cp: ContractPerson;
    period: { id: string; remainingCoverage: number };
    appliedFactor: number;
  },
  validatedServices: readonly MedicalService[],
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

  return persistStudyOrGeneralEventuality(em, coveragePeriodService, {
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

export async function createDerivedStudyOrChildEventualityInTx(
  input: DerivedEventualityInput,
): Promise<Eventuality> {
  if (input.eventualityType === EventualityType.STUDY && input.serviceIds.length === 0) {
    throw new InvalidDomainOperationException(
      'Debe asociar al menos un estudio incluido en el plan activo del afiliado para generar la eventualidad.',
    );
  }

  const { person, cp, period, appliedFactor } = await loadActiveStudyAffiliation(
    input.em,
    input.coveragePeriodService,
    input.systemSettingsService,
    input.personId,
    input.contractPersonId,
  );
  const { validatedServices, overrideNote } = await validateStudyServicesAndFrequency(
    input.em,
    input.serviceFrequencyService,
    {
      cp,
      coveragePeriodId: period.id,
      eventualityType: input.eventualityType,
      serviceIds: input.serviceIds,
      overrideFrequencyLimit: input.overrideFrequencyLimit,
      frequencyOverrideReason: input.frequencyOverrideReason,
    },
  );

  const srvById = new Map(validatedServices.map((s) => [s.id, s]));
  const preloadSpecs = buildStudyPreloadSpecs(
    input.requests,
    srvById,
    validatedServices,
    appliedFactor,
  );
  const estimatedCost =
    input.explicitEstimatedCost !== undefined
      ? Number(input.explicitEstimatedCost)
      : Number(preloadSpecs.reduce((sum, s) => sum + s.cost, 0).toFixed(2));
  const isInternalStaff = Boolean((cp.contract as { isInternalStaff?: boolean }).isInternalStaff);

  const savedChild = await persistStudyOrGeneralEventuality(input.em, input.coveragePeriodService, {
    type: input.eventualityType,
    status: EventualityStatus.SCHEDULED,
    personId: person.id,
    contractPersonId: cp.id,
    coveragePeriodId: period.id,
    remainingCoverage: Number(period.remainingCoverage),
    clinicName: input.clinicName,
    admissionDate: input.admissionDate ? new Date(input.admissionDate) : new Date(),
    appliedFactor,
    estimatedCost,
    notes: [input.baseNote, overrideNote].filter(Boolean).join('\n') || null,
    parentEventualityId: input.parentEventualityId,
    doctorId: input.doctorId,
    medicalServiceId:
      input.explicitPrimaryServiceId ??
      preloadSpecs.find((s) => s.medicalServiceId)?.medicalServiceId ??
      validatedServices[0]?.id ??
      null,
    strictBalanceCheck: input.strictBalanceCheck && !isInternalStaff,
  });

  await savePreloadedStudyDetails(input.em, savedChild.id, preloadSpecs);
  await applyFixedChargesInTx(input.em, {
    eventuality: savedChild,
    coveragePeriodService: input.coveragePeriodService,
    lockCoverage: true,
  });
  await markStudyRequestsConvertedInTx(input.em, input.requests, savedChild.id);

  savedChild.person = person;
  savedChild.contractPerson = cp;
  savedChild.coveragePeriod = period;
  return savedChild;
}
