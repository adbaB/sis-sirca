import { getEndOfMonth, getStartOfMonth } from '../../common/utils/date.util';
import { PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { EventualityType } from '../entities/eventuality.entity';

const AMBULATORY_FREQUENCY_TYPES: ReadonlySet<EventualityType> = new Set([
  EventualityType.APS,
  EventualityType.CONSULTATION,
  EventualityType.STUDY,
]);

export interface EvaluateServiceFrequencyLimitParams {
  readonly eventualityType: EventualityType;
  readonly limitType: PlanServiceLimitType;
  readonly limitQuantity: number | null | undefined;
  readonly usedCount: number;
  readonly serviceName?: string;
}

export type ServiceFrequencyEvaluation =
  | {
      readonly allowed: true;
      readonly remaining: number | null;
    }
  | {
      readonly allowed: false;
      readonly reason: string;
      readonly usedCount: number;
      readonly limitQuantity: number;
    };

export interface ValidateServiceFrequencyOverrideParams {
  readonly userPermissions: readonly string[];
  readonly overrideFrequencyLimit?: boolean;
  readonly frequencyOverrideReason?: string | null;
}

export type ServiceFrequencyOverrideResult =
  | {
      readonly authorized: true;
      readonly note: string;
    }
  | {
      readonly authorized: false;
      readonly reason: string;
      readonly isPermissionError: boolean;
    };

/**
 * Indica si un tipo de eventualidad está sujeto a límites de frecuencia del plan.
 * EMERGENCY y HOSPITALIZATION están estrictamente exentos.
 */
export function isEventualityTypeSubjectToFrequencyLimit(type: EventualityType): boolean {
  return AMBULATORY_FREQUENCY_TYPES.has(type);
}

/**
 * Resuelve la ventana de fechas calendario en America/Caracas para límites MONTHLY.
 * Para límites ANNUAL o UNLIMITED retorna null (se evalúa contra el coveragePeriodId activo).
 */
export function resolveFrequencyPeriodWindow(
  limitType: PlanServiceLimitType,
  now?: Date,
): { readonly start: Date; readonly end: Date } | null {
  if (limitType === PlanServiceLimitType.MONTHLY) {
    return {
      start: getStartOfMonth(now),
      end: getEndOfMonth(now),
    };
  }
  return null;
}

/**
 * Evalúa de forma pura si el afiliado conserva cupo para un servicio médico en su plan.
 */
export function evaluateServiceFrequencyLimit(
  params: EvaluateServiceFrequencyLimitParams,
): ServiceFrequencyEvaluation {
  const { eventualityType, limitType, limitQuantity, usedCount, serviceName } = params;

  if (!isEventualityTypeSubjectToFrequencyLimit(eventualityType)) {
    return { allowed: true, remaining: null };
  }

  if (
    limitType === PlanServiceLimitType.UNLIMITED ||
    limitQuantity === null ||
    limitQuantity === undefined
  ) {
    return { allowed: true, remaining: null };
  }

  const normalizedLimit = Number(limitQuantity);
  const normalizedUsed = Math.max(0, Number(usedCount || 0));

  if (normalizedUsed >= normalizedLimit) {
    const periodLabel = limitType === PlanServiceLimitType.MONTHLY ? 'mensual' : 'anual';
    const serviceLabel = serviceName ? ` para "${serviceName}"` : '';
    return {
      allowed: false,
      usedCount: normalizedUsed,
      limitQuantity: normalizedLimit,
      reason: `Se alcanzó el límite de frecuencia ${periodLabel}${serviceLabel} (${normalizedUsed}/${normalizedLimit}).`,
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, normalizedLimit - normalizedUsed),
  };
}

/**
 * Valida la autorización administrativa y justificación obligatoria para sobrepasar un límite.
 */
export function validateServiceFrequencyOverride(
  params: ValidateServiceFrequencyOverrideParams,
): ServiceFrequencyOverrideResult {
  const { userPermissions, overrideFrequencyLimit, frequencyOverrideReason } = params;

  if (!overrideFrequencyLimit) {
    return {
      authorized: false,
      isPermissionError: false,
      reason: 'No se solicitó excepción administrativa de límite de frecuencia.',
    };
  }

  const hasPermission =
    userPermissions.includes('override:service-limits') ||
    userPermissions.includes('manage:eventualities');

  if (!hasPermission) {
    return {
      authorized: false,
      isPermissionError: true,
      reason:
        'No posee permiso (override:service-limits) para autorizar excepciones al límite de frecuencia.',
    };
  }

  const trimmedReason = frequencyOverrideReason?.trim() ?? '';
  if (!trimmedReason) {
    return {
      authorized: false,
      isPermissionError: false,
      reason:
        'Debe indicar una justificación obligatoria (frequencyOverrideReason) para autorizar la excepción de límite.',
    };
  }

  return {
    authorized: true,
    note: `[Excepción Límite de Frecuencia]: ${trimmedReason}`,
  };
}
