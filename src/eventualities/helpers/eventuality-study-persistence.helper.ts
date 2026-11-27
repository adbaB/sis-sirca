import { EntityManager } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Person } from '../../persons/entities/person.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { ServiceFrequencyService } from '../services/service-frequency.service';
import { generateClaimNumber } from './claim-number-generator.helper';
import { StudyPreloadSpec } from './eventuality-study.helper';
import { assertServiceCoveredForAffiliation } from './service-eligibility.helper';

export async function loadActiveStudyAffiliation(
  em: EntityManager,
  coveragePeriodService: CoveragePeriodService,
  systemSettingsService: SystemSettingsService,
  personId: string,
  contractPersonId: string,
) {
  const person = await em.getRepository(Person).findOne({ where: { id: personId } });
  if (!person) throw new EntityNotFoundException('Persona', personId);
  const cp = await em.getRepository(ContractPerson).findOne({
    where: { id: contractPersonId },
    relations: ['contract', 'plan', 'person', 'person.plan'],
  });
  if (!cp || !cp.contract || cp.contract.status !== ContractStatus.ACTIVE) {
    throw new InvalidDomainOperationException('El afiliado no posee un contrato activo vigente.');
  }
  const period = await coveragePeriodService.getOrCreateActivePeriod(cp.id, em);
  const effectivePlan = cp.plan ?? cp.person?.plan;
  const appliedFactor = effectivePlan?.profitFactor
    ? Number(effectivePlan.profitFactor)
    : await systemSettingsService.getNumeric('DEFAULT_SERVICE_PRICE_FACTOR', 2.0);
  return { person, cp, period, appliedFactor };
}

export async function savePreloadedStudyDetails(
  em: EntityManager,
  eventualityId: string,
  specs: readonly StudyPreloadSpec[],
): Promise<void> {
  if (specs.length === 0) return;
  const detailRepo = em.getRepository(EventualityExtractionDetail);
  await detailRepo.save(
    specs.map((spec) =>
      detailRepo.create({
        eventualityId,
        medicalServiceId: spec.medicalServiceId ?? null,
        category: ConsumptionCategory.SERVICIO,
        itemName: spec.itemName,
        quantity: 1,
        unitCost: spec.cost,
        totalCost: spec.cost,
        calculatedSalePrice: spec.salePrice,
        status: ExtractionStatus.ADDED,
      }),
    ),
  );
}

export async function validateStudyServicesAndFrequency(
  em: EntityManager,
  serviceFrequencyService: ServiceFrequencyService,
  params: {
    cp: ContractPerson;
    coveragePeriodId: string;
    eventualityType: EventualityType;
    serviceIds: readonly string[];
    overrideFrequencyLimit?: boolean;
    frequencyOverrideReason?: string;
  },
) {
  const uniqueIds = Array.from(new Set(params.serviceIds.filter(Boolean)));
  const validatedServices: MedicalService[] = [];
  for (const srvId of uniqueIds) {
    validatedServices.push(await assertServiceCoveredForAffiliation(em, params.cp, srvId));
  }
  const { overrideNote } = await serviceFrequencyService.assertWithinFrequencyLimit({
    em,
    contractPerson: params.cp,
    coveragePeriodId: params.coveragePeriodId,
    eventualityType: params.eventualityType,
    medicalServiceIds: uniqueIds,
    overrideFrequencyLimit: params.overrideFrequencyLimit,
    frequencyOverrideReason: params.frequencyOverrideReason,
  });
  return { validatedServices, overrideNote };
}

export async function persistStudyOrGeneralEventuality(
  em: EntityManager,
  coveragePeriodService: CoveragePeriodService,
  params: {
    type: EventualityType;
    status: EventualityStatus;
    personId: string;
    contractPersonId: string;
    coveragePeriodId: string;
    remainingCoverage: number;
    clinicName: string;
    admissionDate: Date;
    appliedFactor: number;
    estimatedCost: number;
    notes: string | null;
    parentEventualityId: string | null;
    doctorId: string | null;
    medicalServiceId: string | null;
    strictBalanceCheck: boolean;
  },
): Promise<Eventuality> {
  const coverageToLock = Number((params.estimatedCost * params.appliedFactor).toFixed(2));
  let effectiveLock = 0;
  if (coverageToLock > 0) {
    if (params.remainingCoverage < coverageToLock) {
      if (params.strictBalanceCheck) {
        throw new InvalidDomainOperationException(
          'Saldo insuficiente en la póliza para reservar este servicio.',
        );
      }
    } else {
      await coveragePeriodService.lockCoverageAmount(params.coveragePeriodId, coverageToLock, em);
      effectiveLock = coverageToLock;
    }
  }

  const { claimNumber } = await generateClaimNumber(em);
  const evtRepo = em.getRepository(Eventuality);
  return evtRepo.save(
    evtRepo.create({
      claimNumber,
      type: params.type,
      status: params.status,
      requiresApproval: false,
      personId: params.personId,
      contractPersonId: params.contractPersonId,
      coveragePeriodId: params.coveragePeriodId,
      clinicName: params.clinicName,
      admissionDate: params.admissionDate,
      appliedFactor: params.appliedFactor,
      reservedCoverageAmount: effectiveLock,
      totalCost: params.estimatedCost,
      totalCoverageDeducted: effectiveLock,
      notes: params.notes,
      parentEventualityId: params.parentEventualityId,
      doctorId: params.doctorId,
      medicalServiceId: params.medicalServiceId,
    }),
  );
}
