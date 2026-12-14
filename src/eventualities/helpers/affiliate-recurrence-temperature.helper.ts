import { formatToISODateString } from '../../common/utils/date.util';
import {
  AffiliateCoveragePeriodSnapshot,
  AffiliateRecurrenceTemperature,
  RecurrenceTemperatureLevel,
} from '../interfaces/contract-eventualities-overview.interface';

export interface CalculateTemperatureInput {
  readonly recent90dCount: number;
  readonly activePeriodCount: number;
  readonly utilizationPct: number;
  readonly initialCoverage: number;
  readonly consumedCoverage: number;
  readonly reservedCoverage: number;
  readonly totalValidEventualities: number;
}

export interface CoveragePeriodRecordInput {
  readonly id: string;
  readonly periodNumber: number;
  readonly startDate: Date | string;
  readonly expirationDate: Date | string;
  readonly status: 'ACTIVE' | 'CLOSED' | string;
  readonly initialCoverage: number;
  readonly consumedCoverage: number;
  readonly reservedCoverage: number;
  readonly remainingCoverage: number;
}

const LEVEL_LABELS: Readonly<Record<RecurrenceTemperatureLevel, string>> = {
  COLD: 'Bajo',
  WARM: 'Moderado',
  HOT: 'Recurrente',
  CRITICAL: 'Crítico',
};

/**
 * Calcula el porcentaje de cobertura comprometida (consumida + reservada) acotado en [0, 100].
 */
export function calculateCoverageUtilizationPct(
  initialCoverage: number,
  consumedCoverage: number,
  reservedCoverage: number,
): number {
  const safeInitial = Number(initialCoverage) || 0;
  if (safeInitial <= 0) {
    return 0;
  }
  const used =
    Math.max(0, Number(consumedCoverage) || 0) + Math.max(0, Number(reservedCoverage) || 0);
  return Math.min(100, Number(((used / safeInitial) * 100).toFixed(1)));
}

function scoreRecent90d(count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return 10;
  if (count === 2) return 22;
  if (count === 3) return 34;
  return 45;
}

function scorePeriodFrequency(count: number): number {
  if (count <= 0) return 0;
  if (count <= 2) return 5;
  if (count <= 4) return 12;
  if (count <= 6) return 19;
  return 25;
}

function scoreUtilization(utilizationPct: number): number {
  if (utilizationPct < 20) return 0;
  if (utilizationPct < 45) return 8;
  if (utilizationPct < 70) return 16;
  if (utilizationPct < 85) return 24;
  return 30;
}

function resolveTemperatureLevel(
  rawScore: number,
  utilizationPct: number,
  totalValidEventualities: number,
): { readonly level: RecurrenceTemperatureLevel; readonly score: number } {
  if (rawScore >= 75 || (utilizationPct >= 90 && totalValidEventualities >= 1)) {
    return { level: 'CRITICAL', score: Math.max(rawScore, 75) };
  }
  if (rawScore >= 50) return { level: 'HOT', score: rawScore };
  if (rawScore >= 25) return { level: 'WARM', score: rawScore };
  return { level: 'COLD', score: rawScore };
}

/**
 * Calcula el índice compuesto de temperatura de recurrencia (0–100) con desglose transparente.
 */
export function calculateAffiliateTemperature(
  input: CalculateTemperatureInput,
): AffiliateRecurrenceTemperature {
  const recent90dScore = scoreRecent90d(input.recent90dCount);
  const periodFrequencyScore = scorePeriodFrequency(input.activePeriodCount);
  const utilizationScore = scoreUtilization(input.utilizationPct);
  const rawScore = Math.min(100, recent90dScore + periodFrequencyScore + utilizationScore);

  const { level, score } = resolveTemperatureLevel(
    rawScore,
    input.utilizationPct,
    input.totalValidEventualities,
  );

  const used = Math.max(0, input.consumedCoverage) + Math.max(0, input.reservedCoverage);
  const reasons: string[] = [];

  if (
    input.totalValidEventualities === 0 &&
    input.activePeriodCount === 0 &&
    input.utilizationPct === 0
  ) {
    reasons.push('Sin eventualidades registradas en el período activo');
  } else {
    reasons.push(`${input.recent90dCount} eventualidad(es) en los últimos 90 días`);
    reasons.push(`${input.activePeriodCount} atención(es) en el período activo`);
    reasons.push(
      `${input.utilizationPct}% de cobertura comprometida ($${used.toFixed(2)} / $${input.initialCoverage.toFixed(2)})`,
    );
  }

  return {
    level,
    score,
    label: LEVEL_LABELS[level],
    reasons,
    breakdown: {
      recent90dScore,
      periodFrequencyScore,
      utilizationScore,
    },
  };
}

/**
 * Construye un snapshot proyectado cuando el afiliado aún no tiene un período materializado en BD.
 */
export function buildProjectedCoverageSnapshot(
  planCoverage: number,
  startDate?: Date | string | null,
  expirationDate?: Date | string | null,
): AffiliateCoveragePeriodSnapshot {
  const safeCoverage = Math.max(0, Number(planCoverage) || 0);
  return {
    id: null,
    periodNumber: 1,
    startDate: startDate ? formatToISODateString(startDate) || null : null,
    expirationDate: expirationDate ? formatToISODateString(expirationDate) || null : null,
    status: 'PROJECTED',
    initialCoverage: safeCoverage,
    consumedCoverage: 0,
    reservedCoverage: 0,
    remainingCoverage: safeCoverage,
    utilizationPct: 0,
    isProjected: true,
  };
}

/**
 * Mapea un registro de período de cobertura al snapshot de respuesta de API.
 */
export function mapCoveragePeriodToSnapshot(
  period: CoveragePeriodRecordInput,
): AffiliateCoveragePeriodSnapshot {
  const initialCoverage = Number(period.initialCoverage) || 0;
  const consumedCoverage = Number(period.consumedCoverage) || 0;
  const reservedCoverage = Number(period.reservedCoverage) || 0;
  const remainingCoverage = Number(period.remainingCoverage) || 0;
  return {
    id: period.id,
    periodNumber: period.periodNumber,
    startDate: period.startDate ? formatToISODateString(period.startDate) || null : null,
    expirationDate: period.expirationDate
      ? formatToISODateString(period.expirationDate) || null
      : null,
    status: period.status === 'ACTIVE' ? 'ACTIVE' : 'CLOSED',
    initialCoverage,
    consumedCoverage,
    reservedCoverage,
    remainingCoverage,
    utilizationPct: calculateCoverageUtilizationPct(
      initialCoverage,
      consumedCoverage,
      reservedCoverage,
    ),
    isProjected: false,
  };
}

/**
 * Resuelve el período efectivo a mostrar: ACTIVE -> más reciente -> snapshot proyectado del plan.
 */
export function resolveEffectiveCoverageSnapshot(
  periods: readonly AffiliateCoveragePeriodSnapshot[],
  planCoverage: number,
  contractStartDate?: Date | string | null,
  contractExpirationDate?: Date | string | null,
): AffiliateCoveragePeriodSnapshot {
  const active = periods.find((p) => p.status === 'ACTIVE');
  if (active) return active;
  if (periods.length > 0) return periods[0];
  return buildProjectedCoverageSnapshot(planCoverage, contractStartDate, contractExpirationDate);
}
