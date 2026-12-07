import { CoveragePeriodStatus } from '../../contracts/entities/contract-coverage-period.entity';
import { PersonRole } from '../../contracts/entities/contract-person.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import {
  DetailedEventualityInput,
  GeneralStatementResult,
  GeneralStatementRow,
  GeneralTypeSummaryItem,
  StatementPeriodInput,
  TypeBreakdownBucket,
} from '../interfaces/eventuality-statement.interface';
import { buildDetailedStatementBlocks } from './eventuality-statement-detailed.helper';
import {
  EVENTUALITY_TYPE_LABELS,
  EVENTUALITY_TYPE_ORDER,
  formatStatementPeriodLabel,
  isInactiveEventualityStatus,
  roundMoney,
} from './eventuality-statement-labels.helper';

export type * from '../interfaces/eventuality-statement.interface';
export {
  buildDetailedStatementBlocks,
  EVENTUALITY_TYPE_LABELS,
  EVENTUALITY_TYPE_ORDER,
  roundMoney,
};

export function calculateUsagePercentage(
  initialCoverage: number,
  consumedCoverage: number,
  reservedCoverage: number,
): number {
  if (initialCoverage <= 0) return 0;
  const pct = roundMoney(((consumedCoverage + reservedCoverage) / initialCoverage) * 100);
  return Math.min(100, Math.max(0, pct));
}

export function calculateEventualityPatientExcess(
  status: EventualityStatus,
  totalCost: number,
  totalCoverageDeducted: number,
  reservedCoverageAmount: number,
): number {
  if (isInactiveEventualityStatus(status)) return 0;
  const effectiveCovered =
    status === EventualityStatus.CLOSED
      ? totalCoverageDeducted
      : totalCoverageDeducted + reservedCoverageAmount;
  return Math.max(0, roundMoney(totalCost - effectiveCovered));
}

const emptyByType = (): Record<EventualityType, TypeBreakdownBucket> => ({
  [EventualityType.APS]: { count: 0, coveredAmount: 0, totalCost: 0, patientExcess: 0 },
  [EventualityType.CONSULTATION]: { count: 0, coveredAmount: 0, totalCost: 0, patientExcess: 0 },
  [EventualityType.STUDY]: { count: 0, coveredAmount: 0, totalCost: 0, patientExcess: 0 },
  [EventualityType.EMERGENCY]: { count: 0, coveredAmount: 0, totalCost: 0, patientExcess: 0 },
  [EventualityType.HOSPITALIZATION]: { count: 0, coveredAmount: 0, totalCost: 0, patientExcess: 0 },
});

function accumulateBucket(
  target: Record<EventualityType, TypeBreakdownBucket>,
  evt: DetailedEventualityInput,
  excess: number,
): void {
  const prev = target[evt.type];
  target[evt.type] = {
    count: prev.count + 1,
    coveredAmount: roundMoney(prev.coveredAmount + evt.totalCoverageDeducted),
    totalCost: roundMoney(prev.totalCost + evt.totalCost),
    patientExcess: roundMoney(prev.patientExcess + excess),
  };
}

export function buildGeneralStatementRows(
  periods: readonly StatementPeriodInput[],
  eventualities: readonly DetailedEventualityInput[],
): GeneralStatementResult {
  const byTypeTotals = emptyByType();
  let initialCoverageTotal = 0;
  let reservedCoverageTotal = 0;
  let consumedCoverageTotal = 0;
  let remainingCoverageTotal = 0;
  let patientExcessTotal = 0;
  let eventualityCountTotal = 0;

  const rows: GeneralStatementRow[] = periods.map((period) => {
    const byType = emptyByType();
    const activeEvts = eventualities.filter(
      (e) => e.coveragePeriodId === period.id && !isInactiveEventualityStatus(e.status),
    );
    let totalCost = 0;
    let periodExcess = 0;

    for (const evt of activeEvts) {
      const excess = calculateEventualityPatientExcess(
        evt.status,
        evt.totalCost,
        evt.totalCoverageDeducted,
        evt.reservedCoverageAmount,
      );
      accumulateBucket(byType, evt, excess);
      accumulateBucket(byTypeTotals, evt, excess);
      totalCost = roundMoney(totalCost + evt.totalCost);
      periodExcess = roundMoney(periodExcess + excess);
    }

    initialCoverageTotal = roundMoney(initialCoverageTotal + period.initialCoverage);
    reservedCoverageTotal = roundMoney(reservedCoverageTotal + period.reservedCoverage);
    consumedCoverageTotal = roundMoney(consumedCoverageTotal + period.consumedCoverage);
    remainingCoverageTotal = roundMoney(remainingCoverageTotal + period.remainingCoverage);
    patientExcessTotal = roundMoney(patientExcessTotal + periodExcess);
    eventualityCountTotal += activeEvts.length;

    return {
      periodId: period.id,
      contractCode: period.contractCode,
      portfolioName: period.portfolioName,
      identityCard: period.identityCard,
      personName: period.personName,
      roleLabel: period.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado',
      planName: period.planName,
      periodLabel: formatStatementPeriodLabel(period),
      statusLabel: period.status === CoveragePeriodStatus.ACTIVE ? 'Activo' : 'Cerrado',
      initialCoverage: roundMoney(period.initialCoverage),
      reservedCoverage: roundMoney(period.reservedCoverage),
      consumedCoverage: roundMoney(period.consumedCoverage),
      remainingCoverage: roundMoney(period.remainingCoverage),
      usagePercentage: calculateUsagePercentage(
        period.initialCoverage,
        period.consumedCoverage,
        period.reservedCoverage,
      ),
      eventualityCount: activeEvts.length,
      totalCost,
      patientExcessTotal: periodExcess,
      byType,
    };
  });

  const totalCovered = EVENTUALITY_TYPE_ORDER.reduce(
    (sum, t) => roundMoney(sum + byTypeTotals[t].coveredAmount),
    0,
  );
  const typeSummary: GeneralTypeSummaryItem[] = EVENTUALITY_TYPE_ORDER.map((type) => {
    const b = byTypeTotals[type];
    return {
      type,
      label: EVENTUALITY_TYPE_LABELS[type],
      count: b.count,
      totalCost: b.totalCost,
      totalCovered: b.coveredAmount,
      totalPatientExcess: b.patientExcess,
      percentageOfConsumed:
        totalCovered > 0 ? roundMoney((b.coveredAmount / totalCovered) * 100) : 0,
    };
  });

  return {
    rows,
    typeSummary,
    totals: {
      periodCount: periods.length,
      initialCoverageTotal,
      reservedCoverageTotal,
      consumedCoverageTotal,
      remainingCoverageTotal,
      patientExcessTotal,
      eventualityCountTotal,
      byTypeTotals,
    },
  };
}
