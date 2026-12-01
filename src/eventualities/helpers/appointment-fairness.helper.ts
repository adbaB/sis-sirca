import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { BookingChannel, BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';
import { EventualityStatus } from '../enums/eventuality.enum';
import type {
  AffiliateConsultationRecord,
  AffiliateFairnessMetrics,
  EvaluateFairnessBookingInput,
  FairnessBookingEvaluation,
  FairnessConfig,
} from '../interfaces/consultation-fairness.interface';

export type {
  AcquireFairnessLockInput,
  AffiliateConsultationRecord,
  AffiliateFairnessMetrics,
  EvaluateFairnessBookingInput,
  FairnessBookingEvaluation,
  FairnessConfig,
  FairnessLockEvaluationResult,
} from '../interfaces/consultation-fairness.interface';

export const DEFAULT_FAIRNESS_CONFIG: FairnessConfig = {
  enabled: true,
  windowDays: 90,
  lowMaxCount: 1,
  mediumMaxCount: 3,
  horizonLowDays: 30,
  horizonMediumDays: 14,
  horizonHighDays: 7,
  monthlyCap: 2,
  maxActiveFuture: 1,
  reservedPct: 40,
  releaseHours: 48,
};

export function toCaracasDt(val: Date | string): DateTime {
  return val instanceof Date
    ? DateTime.fromJSDate(val).setZone(CARACAS_ZONE)
    : DateTime.fromISO(val, { zone: CARACAS_ZONE }).setZone(CARACAS_ZONE);
}

export function classifyPriorityTier(count90d: number, config: FairnessConfig): PriorityTier {
  if (count90d <= config.lowMaxCount) return PriorityTier.LOW;
  if (count90d <= config.mediumMaxCount) return PriorityTier.MEDIUM;
  return PriorityTier.HIGH;
}

export function resolveHorizonDays(tier: PriorityTier, config: FairnessConfig): number {
  if (tier === PriorityTier.LOW) return config.horizonLowDays;
  if (tier === PriorityTier.MEDIUM) return config.horizonMediumDays;
  return config.horizonHighDays;
}

export function partitionDailyReservedSlots<T extends { readonly isoDateTime: string }>(
  enabledSlots: readonly T[],
  reservedPct: number,
  maxDailyConsultations?: number | null,
): { readonly reservedIsoSet: ReadonlySet<string>; readonly reservedCount: number } {
  const effectiveN =
    maxDailyConsultations != null && maxDailyConsultations > 0
      ? Math.min(enabledSlots.length, maxDailyConsultations)
      : enabledSlots.length;
  if (effectiveN <= 1 || reservedPct <= 0 || enabledSlots.length === 0) {
    return { reservedIsoSet: new Set<string>(), reservedCount: 0 };
  }
  const reservedCount = Math.min(enabledSlots.length, Math.ceil((effectiveN * reservedPct) / 100));
  const startIdx = Math.max(0, enabledSlots.length - reservedCount);
  const reservedIsoSet = new Set(enabledSlots.slice(startIdx).map((s) => s.isoDateTime));
  return { reservedIsoSet, reservedCount };
}

export function isReservedPoolReleased(
  slotDateTime: Date | string,
  now: Date,
  releaseHours: number,
): boolean {
  const slotDt = toCaracasDt(slotDateTime);
  const nowDt = toCaracasDt(now);
  if (!slotDt.isValid || !nowDt.isValid) return false;
  return (slotDt.toMillis() - nowDt.toMillis()) / (1000 * 60 * 60) < releaseHours;
}

export function computeAffiliateFairnessMetrics(
  history: readonly AffiliateConsultationRecord[],
  now: Date,
  config: FairnessConfig,
  targetMonthDate?: Date,
): AffiliateFairnessMetrics {
  const nowDt = toCaracasDt(now);
  const targetDt = targetMonthDate ? toCaracasDt(targetMonthDate) : nowDt;
  const windowStartMs = nowDt.minus({ days: config.windowDays }).startOf('day').toMillis();
  const targetMonthKey = targetDt.toFormat('yyyy-MM');
  const nowMs = nowDt.toMillis();

  let count90d = 0;
  let monthlyCount = 0;
  const activeFutureDates: DateTime[] = [];

  for (const item of history) {
    if (
      item.isMedicalFollowUp ||
      item.status === EventualityStatus.CANCELLED ||
      item.status === EventualityStatus.REJECTED ||
      !item.admissionDate
    ) {
      continue;
    }
    const dt = toCaracasDt(item.admissionDate);
    if (!dt.isValid) continue;
    const ms = dt.toMillis();
    if (ms >= windowStartMs) count90d += 1;
    if (dt.toFormat('yyyy-MM') === targetMonthKey) monthlyCount += 1;
    if (item.status === EventualityStatus.SCHEDULED && ms > nowMs) activeFutureDates.push(dt);
  }

  activeFutureDates.sort((a, b) => a.toMillis() - b.toMillis());
  const activeFutureCount = activeFutureDates.length;
  const priorityTier = classifyPriorityTier(count90d, config);
  const horizonDays = resolveHorizonDays(priorityTier, config);
  const maxBookingDate = nowDt.plus({ days: horizonDays }).toFormat('yyyy-MM-dd');

  let blockedReason: string | null = null;
  let nextOpeningDate: string | null = null;
  if (config.enabled) {
    if (activeFutureCount >= config.maxActiveFuture) {
      blockedReason = `Ya posee ${activeFutureCount} consulta(s) futura(s) activa(s) (máximo ${config.maxActiveFuture}).`;
      const idx = Math.max(0, activeFutureCount - config.maxActiveFuture);
      nextOpeningDate = activeFutureDates[idx].plus({ days: 1 }).toFormat('yyyy-MM-dd');
    } else if (monthlyCount >= config.monthlyCap) {
      blockedReason = `Alcanzó el tope mensual de ${config.monthlyCap} consulta(s) en ${targetMonthKey}.`;
      nextOpeningDate = targetDt.plus({ months: 1 }).startOf('month').toFormat('yyyy-MM-dd');
    }
  }

  return {
    priorityTier,
    count90d,
    monthlyCount,
    activeFutureCount,
    horizonDays,
    maxBookingDate,
    canBookNow: blockedReason === null,
    blockedReason,
    nextOpeningDate,
  };
}

function validateOverrideRequest(
  input: EvaluateFairnessBookingInput,
  priorityTier: PriorityTier,
): FairnessBookingEvaluation | null {
  if (!input.overrideFairness) return null;
  const fail = (reason: string, isPermissionError = false): FairnessBookingEvaluation => ({
    allowed: false,
    isPermissionError,
    reason,
    nextOpeningDate: null,
    priorityTier,
    bookingPool: BookingPool.GENERAL,
    overrideApplied: false,
  });
  if (input.bookingChannel !== BookingChannel.BACKOFFICE) {
    return fail('La excepción de reparto justo solo está permitida desde Backoffice.');
  }
  if (!input.hasOverridePermission) {
    return fail(
      'No posee el permiso consultations:override-fairness para omitir el reparto justo.',
      true,
    );
  }
  if ((input.fairnessOverrideReason ?? '').trim().length < 10) {
    return fail('El motivo de excepción de reparto justo debe tener al menos 10 caracteres.');
  }
  return null;
}

export function evaluateFairnessBooking(
  input: EvaluateFairnessBookingInput,
): FairnessBookingEvaluation {
  const slotDt = toCaracasDt(input.scheduledAt);
  const nowDt = toCaracasDt(input.now);
  const metrics = computeAffiliateFairnessMetrics(
    input.history,
    input.now,
    input.config,
    slotDt.isValid ? slotDt.toJSDate() : input.now,
  );
  const isReservedActive =
    input.slotInReservedBlock &&
    !isReservedPoolReleased(input.scheduledAt, input.now, input.config.releaseHours);
  const bookingPool = isReservedActive ? BookingPool.RESERVED : BookingPool.GENERAL;

  const allow = (pool: BookingPool, overrideApplied = false): FairnessBookingEvaluation => ({
    allowed: true,
    nextOpeningDate: null,
    priorityTier: metrics.priorityTier,
    bookingPool: pool,
    overrideApplied,
  });
  const block = (reason: string, nextOpeningDate: string | null): FairnessBookingEvaluation => ({
    allowed: false,
    reason,
    nextOpeningDate,
    priorityTier: metrics.priorityTier,
    bookingPool,
    overrideApplied: false,
  });

  if (input.isMedicalFollowUp || !input.config.enabled) return allow(BookingPool.GENERAL);
  const overrideErr = validateOverrideRequest(input, metrics.priorityTier);
  if (overrideErr) return overrideErr;
  if (input.overrideFairness) return allow(BookingPool.GENERAL, true);
  if (metrics.blockedReason) return block(metrics.blockedReason, metrics.nextOpeningDate);

  const maxHorizonDt = nowDt.plus({ days: metrics.horizonDays }).startOf('day');
  if (slotDt.isValid && slotDt.startOf('day') > maxHorizonDt) {
    return block(
      `Su nivel de prioridad (${metrics.priorityTier}) permite agendar hasta ${metrics.horizonDays} días de anticipación (${metrics.maxBookingDate}).`,
      slotDt.minus({ days: metrics.horizonDays }).toFormat('yyyy-MM-dd'),
    );
  }
  if (isReservedActive && metrics.priorityTier !== PriorityTier.LOW) {
    return block(
      `Este cupo está reservado para afiliados de prioridad baja hasta ${input.config.releaseHours}h antes del turno.`,
      slotDt.minus({ hours: input.config.releaseHours }).toFormat('yyyy-MM-dd'),
    );
  }
  return allow(bookingPool);
}
