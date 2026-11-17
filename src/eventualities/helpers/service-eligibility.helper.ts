import { EntityManager } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export type ServiceEligibilityEvaluation =
  | {
      readonly status: 'COVERED';
      readonly medicalServiceId: string;
      readonly medicalServiceName: string;
      readonly waitingPeriodDays: number;
      readonly copayAmount: number;
      readonly copayPercentage: number;
    }
  | {
      readonly status: 'EXCLUDED';
      readonly medicalServiceId: string;
      readonly medicalServiceName: string;
      readonly reason: string;
      readonly source: string;
      readonly matchedBy: 'SERVICE' | 'CATEGORY';
    }
  | {
      readonly status: 'WAITING_PERIOD';
      readonly medicalServiceId: string;
      readonly medicalServiceName: string;
      readonly waitingPeriodDays: number;
      readonly remainingWaitingPeriodDays: number;
      readonly effectiveDate: Date;
    }
  | {
      readonly status: 'NOT_IN_PLAN';
      readonly medicalServiceId: string;
      readonly medicalServiceName: string;
      readonly planName: string;
    };

export interface EvaluateServiceEligibilityParams {
  readonly medicalService: Pick<MedicalService, 'id' | 'name' | 'categoryId'>;
  readonly planName: string;
  readonly planService: Pick<
    PlanService,
    'waitingPeriodDays' | 'copayAmount' | 'copayPercentage'
  > | null;
  readonly exclusions: readonly Pick<
    ContractPersonExclusion,
    'medicalServiceId' | 'serviceCategoryId' | 'reason' | 'source'
  >[];
  readonly affiliationDate: Date | string;
  readonly now?: Date;
}

/**
 * Calcula los días calendario UTC transcurridos desde la fecha de afiliación (mínimo 0).
 */
export function calculateAffiliationDaysElapsed(
  affiliationDate: Date | string,
  now: Date = new Date(),
): number {
  const nowDateOnly = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const affDate = new Date(affiliationDate);
  const affDateOnly = new Date(
    Date.UTC(affDate.getUTCFullYear(), affDate.getUTCMonth(), affDate.getUTCDate()),
  );
  const diffTime = nowDateOnly.getTime() - affDateOnly.getTime();
  return Math.max(0, Math.floor(diffTime / MS_PER_DAY));
}

/**
 * Evalúa de forma pura si un servicio médico está cubierto para una afiliación
 * siguiendo el orden estricto: NOT_IN_PLAN -> EXCLUDED -> WAITING_PERIOD -> COVERED.
 */
export function evaluateServiceEligibility(
  params: EvaluateServiceEligibilityParams,
): ServiceEligibilityEvaluation {
  const { medicalService, planName, planService, exclusions, affiliationDate, now } = params;

  if (!planService) {
    return {
      status: 'NOT_IN_PLAN',
      medicalServiceId: medicalService.id,
      medicalServiceName: medicalService.name,
      planName,
    };
  }

  const serviceExclusion = exclusions.find((ex) => ex.medicalServiceId === medicalService.id);
  const categoryExclusion = medicalService.categoryId
    ? exclusions.find(
        (ex) => !ex.medicalServiceId && ex.serviceCategoryId === medicalService.categoryId,
      )
    : undefined;
  const matchingExclusion = serviceExclusion ?? categoryExclusion;

  if (matchingExclusion) {
    return {
      status: 'EXCLUDED',
      medicalServiceId: medicalService.id,
      medicalServiceName: medicalService.name,
      reason: matchingExclusion.reason,
      source: matchingExclusion.source,
      matchedBy: serviceExclusion ? 'SERVICE' : 'CATEGORY',
    };
  }

  const waitingPeriodDays = Number(planService.waitingPeriodDays ?? 0);
  const daysElapsed = calculateAffiliationDaysElapsed(affiliationDate, now);

  if (daysElapsed < waitingPeriodDays) {
    const affDate = new Date(affiliationDate);
    const affDateOnly = new Date(
      Date.UTC(affDate.getUTCFullYear(), affDate.getUTCMonth(), affDate.getUTCDate()),
    );
    const effectiveDate = new Date(affDateOnly.getTime() + waitingPeriodDays * MS_PER_DAY);

    return {
      status: 'WAITING_PERIOD',
      medicalServiceId: medicalService.id,
      medicalServiceName: medicalService.name,
      waitingPeriodDays,
      remainingWaitingPeriodDays: waitingPeriodDays - daysElapsed,
      effectiveDate,
    };
  }

  return {
    status: 'COVERED',
    medicalServiceId: medicalService.id,
    medicalServiceName: medicalService.name,
    waitingPeriodDays,
    copayAmount: Number(planService.copayAmount ?? 0),
    copayPercentage: Number(planService.copayPercentage ?? 0),
  };
}

/**
 * Formatea un mensaje descriptivo de rechazo para excepciones de dominio.
 */
export function formatEligibilityRejectionMessage(
  evalResult: Exclude<ServiceEligibilityEvaluation, { status: 'COVERED' }>,
): string {
  switch (evalResult.status) {
    case 'NOT_IN_PLAN':
      return `El servicio médico "${evalResult.medicalServiceName}" no se encuentra incluido en el plan "${evalResult.planName}" del afiliado.`;
    case 'EXCLUDED':
      return `El servicio "${evalResult.medicalServiceName}" se encuentra EXCLUIDO para este afiliado. Motivo: ${evalResult.reason}.`;
    case 'WAITING_PERIOD':
      return `El servicio "${evalResult.medicalServiceName}" se encuentra en período de carencia (restan ${evalResult.remainingWaitingPeriodDays} día(s); disponible a partir del ${evalResult.effectiveDate.toISOString().slice(0, 10)}).`;
  }
}

/**
 * Valida dentro de una transacción TypeORM que un servicio médico esté incluido en el plan,
 * no tenga exclusiones activas y haya superado su período de carencia para la afiliación.
 */
export async function assertServiceCoveredForAffiliation(
  em: EntityManager,
  cp: ContractPerson,
  medicalServiceId: string,
): Promise<MedicalService> {
  const medicalService = await em.getRepository(MedicalService).findOne({
    where: { id: medicalServiceId },
    relations: { category: true },
  });
  if (!medicalService) {
    throw new EntityNotFoundException('Servicio médico', medicalServiceId);
  }

  const effectivePlan = cp.plan ?? cp.person?.plan;
  if (!effectivePlan?.id) {
    throw new InvalidDomainOperationException(
      'El afiliado no posee un plan de salud asignado en su contrato activo.',
    );
  }

  const [planService, exclusions] = await Promise.all([
    em.getRepository(PlanService).findOne({
      where: { planId: effectivePlan.id, medicalServiceId },
    }),
    em.getRepository(ContractPersonExclusion).find({
      where: { contractPersonId: cp.id },
    }),
  ]);

  const evaluation = evaluateServiceEligibility({
    medicalService,
    planName: effectivePlan.name || 'Plan asignado',
    planService,
    exclusions: exclusions ?? [],
    affiliationDate: cp.affiliationDate ?? cp.contract?.affiliationDate ?? new Date(),
  });

  if (evaluation.status !== 'COVERED') {
    throw new InvalidDomainOperationException(formatEligibilityRejectionMessage(evaluation));
  }

  return medicalService;
}
