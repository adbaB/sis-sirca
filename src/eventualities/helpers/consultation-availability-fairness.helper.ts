import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import type { Doctor } from '../../doctors/entities/doctor.entity';
import {
  buildDoctorAvailability,
  type DoctorDayAvailability,
} from '../../doctors/helpers/doctor-availability.helper';
import type {
  ConsultationAvailabilityDay,
  ConsultationAvailabilitySlot,
  ConsultationFairnessStatusResponse,
} from '../dto/consultation-fairness.dto';
import { BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';
import type {
  AffiliateConsultationRecord,
  FairnessConfig,
} from '../interfaces/consultation-fairness.interface';
import {
  computeAffiliateFairnessMetrics,
  isReservedPoolReleased,
  partitionDailyReservedSlots,
} from './appointment-fairness.helper';

export function buildFairnessStatusResponse(
  contractPersonId: string,
  history: readonly AffiliateConsultationRecord[],
  config: FairnessConfig,
  now: Date,
): ConsultationFairnessStatusResponse {
  const metrics = computeAffiliateFairnessMetrics(history, now, config);
  return {
    contractPersonId,
    fairnessEnabled: config.enabled,
    priorityTier: metrics.priorityTier,
    count90d: metrics.count90d,
    monthlyCount: metrics.monthlyCount,
    monthlyCap: config.monthlyCap,
    activeFutureCount: metrics.activeFutureCount,
    maxActiveFuture: config.maxActiveFuture,
    horizonDays: metrics.horizonDays,
    maxBookingDate: metrics.maxBookingDate,
    canBookNow: metrics.canBookNow,
    blockedReason: metrics.blockedReason,
    nextOpeningDate: metrics.nextOpeningDate,
  };
}

export function mapFairnessDayAvailability(
  day: DoctorDayAvailability,
  status: ConsultationFairnessStatusResponse,
  config: FairnessConfig,
  isFollowUp: boolean,
  now: Date,
): {
  readonly day: ConsultationAvailabilityDay;
  readonly eligibleCount: number;
  readonly earliestReleaseDate: string | null;
} {
  const withinHorizon = !config.enabled || isFollowUp || day.date <= status.maxBookingDate;
  const { reservedIsoSet } = partitionDailyReservedSlots(
    day.slots,
    config.reservedPct,
    day.maxDaily,
  );
  let eligibleCount = 0;
  let earliestReleaseDate: string | null = null;

  const slots: ConsultationAvailabilitySlot[] = day.slots.map((slot) => {
    const inReserved = reservedIsoSet.has(slot.isoDateTime);
    const released =
      !inReserved || isReservedPoolReleased(slot.isoDateTime, now, config.releaseHours);
    const bookingPool = inReserved && !released ? BookingPool.RESERVED : BookingPool.GENERAL;
    const poolOk = bookingPool === BookingPool.GENERAL || status.priorityTier === PriorityTier.LOW;
    const eligible =
      slot.status === 'AVAILABLE' &&
      (isFollowUp || !config.enabled || (withinHorizon && status.canBookNow && poolOk));

    let ineligibleReason: string | undefined;
    if (slot.status === 'AVAILABLE' && !eligible) {
      if (!status.canBookNow) ineligibleReason = status.blockedReason ?? undefined;
      else if (!withinHorizon) {
        ineligibleReason = `Fuera del horizonte de ${status.horizonDays} días.`;
      } else if (!poolOk) {
        ineligibleReason = `Cupo reservado para prioridad baja hasta ${config.releaseHours}h antes.`;
        if (!earliestReleaseDate) {
          earliestReleaseDate = DateTime.fromISO(slot.isoDateTime, { zone: CARACAS_ZONE })
            .minus({ hours: config.releaseHours })
            .toFormat('yyyy-MM-dd');
        }
      }
    }
    if (eligible) eligibleCount += 1;
    return {
      startTime: slot.startTime,
      endTime: slot.endTime,
      isoDateTime: slot.isoDateTime,
      status: slot.status,
      bookingPool,
      eligible,
      ineligibleReason,
    };
  });

  return {
    day: {
      date: day.date,
      dayOfWeek: day.dayOfWeek,
      enabled: day.enabled,
      withinHorizon,
      eligibleCount,
      slots,
    },
    eligibleCount,
    earliestReleaseDate,
  };
}

export function isSlotInDoctorReservedBlock(
  doctor: Doctor,
  dateStr: string,
  startTime: string,
  reservedPct: number,
): boolean {
  if (!startTime) return false;
  const summary = buildDoctorAvailability({
    config: {
      consultationDurationMinutes: doctor.consultationDurationMinutes || 30,
      maxDailyConsultations: doctor.maxDailyConsultations ?? null,
      maxWeeklyConsultations: doctor.maxWeeklyConsultations ?? null,
      maxMonthlyConsultations: doctor.maxMonthlyConsultations ?? null,
      weeklySchedule: doctor.weeklySchedule || [],
    },
    startDate: dateStr,
    endDate: dateStr,
    appointments: [],
  });
  const daySlots = summary.days[0]?.slots ?? [];
  const { reservedIsoSet } = partitionDailyReservedSlots(
    daySlots,
    reservedPct,
    doctor.maxDailyConsultations,
  );
  const matched = daySlots.find((s) => s.startTime === startTime);
  return matched ? reservedIsoSet.has(matched.isoDateTime) : false;
}
