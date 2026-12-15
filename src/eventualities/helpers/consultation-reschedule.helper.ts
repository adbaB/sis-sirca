import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';

export const DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS = 24;

export type RescheduleWindowEvaluation =
  | {
      readonly status: 'ALLOWED';
      readonly canReschedule: true;
      readonly hoursRemaining: number;
    }
  | {
      readonly status: 'BLOCKED';
      readonly canReschedule: false;
      readonly hoursRemaining: number;
      readonly reason: string;
    };

function toCaracasDateTime(value: Date | string): DateTime {
  return value instanceof Date
    ? DateTime.fromJSDate(value).setZone(CARACAS_ZONE)
    : DateTime.fromISO(value, { zone: CARACAS_ZONE }).setZone(CARACAS_ZONE);
}

/**
 * Evalúa si una cita agendada cumple la antelación mínima (por defecto 24h)
 * para permitir reagendamiento desde el canal de WhatsApp.
 */
export function evaluateRescheduleWindow(
  scheduledAt: Date | string | null | undefined,
  now: Date = new Date(),
  minHoursBefore: number = DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
): RescheduleWindowEvaluation {
  if (!scheduledAt) {
    return {
      status: 'BLOCKED',
      canReschedule: false,
      hoursRemaining: 0,
      reason: 'La cita no tiene una fecha programada válida para reagendar.',
    };
  }

  const slotDt = toCaracasDateTime(scheduledAt);
  const nowDt = toCaracasDateTime(now);
  if (!slotDt.isValid || !nowDt.isValid) {
    return {
      status: 'BLOCKED',
      canReschedule: false,
      hoursRemaining: 0,
      reason: 'La cita no tiene una fecha programada válida para reagendar.',
    };
  }

  const hoursRemaining = (slotDt.toMillis() - nowDt.toMillis()) / (1000 * 60 * 60);
  if (hoursRemaining <= 0) {
    return {
      status: 'BLOCKED',
      canReschedule: false,
      hoursRemaining: 0,
      reason: 'La cita ya ocurrió o está en curso y no puede ser reagendada.',
    };
  }

  if (hoursRemaining < minHoursBefore) {
    return {
      status: 'BLOCKED',
      canReschedule: false,
      hoursRemaining,
      reason: `Faltan menos de ${minHoursBefore} horas para tu cita, por lo que ya no puede ser reagendada por WhatsApp.`,
    };
  }

  return {
    status: 'ALLOWED',
    canReschedule: true,
    hoursRemaining,
  };
}
