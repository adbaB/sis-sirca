import { DateTime } from 'luxon';
import { CARACAS_ZONE, formatDateES } from '../../common/utils/date.util';
import { CoveragePeriodStatus } from '../../contracts/entities/contract-coverage-period.entity';
import { PersonRole } from '../../contracts/entities/contract-person.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import {
  DetailedEventualityInput,
  DetailedEventualityRow,
  DetailedMovementInput,
  DetailedMovementRow,
  DetailedPeriodBlock,
  DetailedStatementResult,
  StatementPeriodInput,
} from '../interfaces/eventuality-statement.interface';
import {
  EVENTUALITY_STATUS_LABELS,
  EVENTUALITY_TYPE_LABELS,
  formatStatementPeriodLabel,
  isInactiveEventualityStatus,
  MOVEMENT_CATEGORY_LABELS,
  roundMoney,
} from './eventuality-statement-labels.helper';

function calcPatientExcess(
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

function mapEventualityMovements(
  evtId: string,
  movsInWindow: readonly DetailedMovementInput[],
  balanceByMovId: ReadonlyMap<string, number>,
  fallbackBalance: number,
): { rows: DetailedMovementRow[]; deductedSum: number } {
  let deductedSum = 0;
  const rows = movsInWindow
    .filter((m) => m.eventualityId === evtId)
    .map<DetailedMovementRow>((m) => {
      deductedSum = roundMoney(deductedSum + m.coverageDeductedAmount);
      return {
        id: m.id,
        eventualityId: m.eventualityId,
        category: m.category,
        categoryLabel: MOVEMENT_CATEGORY_LABELS[m.category] || m.category,
        description: m.description,
        costAmount: roundMoney(m.costAmount),
        coverageDeductedAmount: roundMoney(m.coverageDeductedAmount),
        consumesLimit: m.consumesLimit,
        dateFormatted: formatDateES(m.createdAt, 'dd/MM/yyyy HH:mm'),
        runningRemainingBalance: balanceByMovId.get(m.id) ?? fallbackBalance,
      };
    });
  return { rows, deductedSum };
}

function buildPeriodBlock(
  period: StatementPeriodInput,
  activeEvts: readonly DetailedEventualityInput[],
  periodMovements: readonly DetailedMovementInput[],
  startMs: number | null,
  endMs: number | null,
  eventualityType?: EventualityType,
): DetailedPeriodBlock {
  const priorDeducted =
    startMs !== null
      ? periodMovements
          .filter((m) => new Date(m.createdAt).getTime() < startMs)
          .reduce((sum, m) => roundMoney(sum + m.coverageDeductedAmount), 0)
      : 0;

  const openingBalance =
    startMs !== null
      ? Math.max(0, roundMoney(period.initialCoverage - priorDeducted))
      : roundMoney(period.initialCoverage);

  let running = openingBalance;
  const balanceByMovId = new Map<string, number>();
  const movsInWindow = periodMovements.filter((m) => {
    const ts = new Date(m.createdAt).getTime();
    return (startMs === null || ts >= startMs) && (endMs === null || ts <= endMs);
  });
  for (const mov of movsInWindow) {
    running = Math.max(0, roundMoney(running - mov.coverageDeductedAmount));
    balanceByMovId.set(mov.id, running);
  }

  const visibleEvts = activeEvts
    .filter((evt) => {
      if (eventualityType && evt.type !== eventualityType) return false;
      if (startMs === null && endMs === null) return true;
      const evtTs = new Date(evt.createdAt).getTime();
      const evtInRange =
        (startMs === null || evtTs >= startMs) && (endMs === null || evtTs <= endMs);
      return evtInRange || movsInWindow.some((m) => m.eventualityId === evt.id);
    })
    .slice()
    .sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
        a.id.localeCompare(b.id),
    );

  let totalDeductedInMovements = 0;
  const eventualities: DetailedEventualityRow[] = visibleEvts.map((evt) => {
    const { rows: evtMovs, deductedSum } = mapEventualityMovements(
      evt.id,
      movsInWindow,
      balanceByMovId,
      running,
    );
    totalDeductedInMovements = roundMoney(totalDeductedInMovements + deductedSum);
    return {
      id: evt.id,
      claimNumber: evt.claimNumber || 'Sin N°',
      type: evt.type,
      typeLabel: EVENTUALITY_TYPE_LABELS[evt.type] || evt.type,
      status: evt.status,
      statusLabel: EVENTUALITY_STATUS_LABELS[evt.status] || evt.status,
      dateFormatted: formatDateES(evt.createdAt, 'dd/MM/yyyy'),
      providerLabel: evt.clinicName || evt.doctorName || 'Atención Directa',
      totalCost: roundMoney(evt.totalCost),
      totalCoverageDeducted: roundMoney(evt.totalCoverageDeducted),
      reservedCoverageAmount: roundMoney(evt.reservedCoverageAmount),
      patientExcessAmount: calcPatientExcess(
        evt.status,
        evt.totalCost,
        evt.totalCoverageDeducted,
        evt.reservedCoverageAmount,
      ),
      closingRemainingBalance:
        evtMovs.length > 0
          ? evtMovs[evtMovs.length - 1].runningRemainingBalance
          : roundMoney(period.remainingCoverage),
      movements: evtMovs,
    };
  });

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
    openingBalance,
    reservedCoverage: roundMoney(period.reservedCoverage),
    consumedCoverage: roundMoney(period.consumedCoverage),
    remainingCoverage: roundMoney(period.remainingCoverage),
    totalDeductedInMovements,
    eventualities,
  };
}

export function buildDetailedStatementBlocks(
  periods: readonly StatementPeriodInput[],
  eventualities: readonly DetailedEventualityInput[],
  movements: readonly DetailedMovementInput[],
  options?: {
    readonly startDate?: string;
    readonly endDate?: string;
    readonly eventualityType?: EventualityType;
  },
): DetailedStatementResult {
  const startMs = options?.startDate
    ? DateTime.fromISO(options.startDate, { zone: CARACAS_ZONE }).startOf('day').toMillis()
    : null;
  const endMs = options?.endDate
    ? DateTime.fromISO(options.endDate, { zone: CARACAS_ZONE }).endOf('day').toMillis()
    : null;

  const blocks = periods.map((period) => {
    const activeEvts = eventualities.filter(
      (e) => e.coveragePeriodId === period.id && !isInactiveEventualityStatus(e.status),
    );
    const activeIds = new Set(activeEvts.map((e) => e.id));
    const periodMovs = movements
      .filter((m) => m.coveragePeriodId === period.id && activeIds.has(m.eventualityId))
      .slice()
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
          a.id.localeCompare(b.id),
      );
    return buildPeriodBlock(
      period,
      activeEvts,
      periodMovs,
      startMs,
      endMs,
      options?.eventualityType,
    );
  });

  const allEvts = blocks.flatMap((b) => b.eventualities);
  return {
    blocks,
    grandTotals: {
      totalPeriods: blocks.length,
      totalEventualities: allEvts.length,
      totalMovements: allEvts.reduce((s, e) => s + e.movements.length, 0),
      totalCost: allEvts.reduce((s, e) => roundMoney(s + e.totalCost), 0),
      totalCovered: allEvts.reduce((s, e) => roundMoney(s + e.totalCoverageDeducted), 0),
      totalReserved: allEvts.reduce((s, e) => roundMoney(s + e.reservedCoverageAmount), 0),
      totalPatientExcess: allEvts.reduce((s, e) => roundMoney(s + e.patientExcessAmount), 0),
    },
  };
}
