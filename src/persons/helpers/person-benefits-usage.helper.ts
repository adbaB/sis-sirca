import { EntityManager } from 'typeorm';
import {
  ContractCoveragePeriod,
  CoveragePeriodStatus,
} from '../../contracts/entities/contract-coverage-period.entity';
import {
  buildServiceUsageSummary,
  type ServiceUsageSummary,
} from '../../eventualities/helpers/service-frequency-limit.helper';
import { countServicesUsageByWindow } from '../../eventualities/helpers/service-usage-counter.helper';
import { PlanService, PlanServiceLimitType } from '../../plans/entities/plan-service.entity';

/**
 * Calcula en lote el uso por servicio con límite (MONTHLY/ANNUAL) de un afiliado.
 * Ejecuta como máximo 1 consulta para servicios MONTHLY y 1 para ANNUAL (sin N+1).
 */
export async function resolveUsageByService(
  em: EntityManager,
  contractPersonId: string,
  planServices: readonly PlanService[],
): Promise<Map<string, ServiceUsageSummary>> {
  const usage = new Map<string, ServiceUsageSummary>();
  const limited = planServices.filter(
    (ps) => ps.limitType !== PlanServiceLimitType.UNLIMITED && ps.limitQuantity != null,
  );
  if (limited.length === 0) return usage;

  const monthlyIds = limited
    .filter((ps) => ps.limitType === PlanServiceLimitType.MONTHLY)
    .map((ps) => ps.medicalServiceId);
  const annualIds = limited
    .filter((ps) => ps.limitType === PlanServiceLimitType.ANNUAL)
    .map((ps) => ps.medicalServiceId);

  const period =
    annualIds.length > 0
      ? await em.getRepository(ContractCoveragePeriod).findOne({
          where: { contractPersonId, status: CoveragePeriodStatus.ACTIVE },
        })
      : null;

  const [monthlyCounts, annualCounts] = await Promise.all([
    countServicesUsageByWindow(
      em,
      contractPersonId,
      null,
      monthlyIds,
      PlanServiceLimitType.MONTHLY,
    ),
    countServicesUsageByWindow(
      em,
      contractPersonId,
      period?.id ?? null,
      annualIds,
      PlanServiceLimitType.ANNUAL,
    ),
  ]);

  for (const ps of limited) {
    const usedCount =
      ps.limitType === PlanServiceLimitType.MONTHLY
        ? (monthlyCounts.get(ps.medicalServiceId) ?? 0)
        : (annualCounts.get(ps.medicalServiceId) ?? 0);

    usage.set(
      ps.medicalServiceId,
      buildServiceUsageSummary({
        limitType: ps.limitType,
        limitQuantity: ps.limitQuantity,
        usedCount,
      }),
    );
  }
  return usage;
}
