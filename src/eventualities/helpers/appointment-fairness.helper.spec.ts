import { describe, expect, it } from 'vitest';
import { BookingChannel, BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';
import { EventualityStatus } from '../enums/eventuality.enum';
import {
  classifyPriorityTier,
  computeAffiliateFairnessMetrics,
  DEFAULT_FAIRNESS_CONFIG,
  evaluateFairnessBooking,
  isReservedPoolReleased,
  partitionDailyReservedSlots,
  resolveHorizonDays,
  type AffiliateConsultationRecord,
} from './appointment-fairness.helper';

describe('appointment-fairness.helper', () => {
  const now = new Date('2026-11-10T14:00:00.000Z'); // 10:00 Caracas

  describe('classifyPriorityTier & resolveHorizonDays', () => {
    it('classifies 0-1 as LOW (30d), 2-3 as MEDIUM (14d), and 4+ as HIGH (7d)', () => {
      expect(classifyPriorityTier(0, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.LOW);
      expect(classifyPriorityTier(1, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.LOW);
      expect(classifyPriorityTier(2, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.MEDIUM);
      expect(classifyPriorityTier(3, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.MEDIUM);
      expect(classifyPriorityTier(4, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.HIGH);
      expect(classifyPriorityTier(9, DEFAULT_FAIRNESS_CONFIG)).toBe(PriorityTier.HIGH);

      expect(resolveHorizonDays(PriorityTier.LOW, DEFAULT_FAIRNESS_CONFIG)).toBe(30);
      expect(resolveHorizonDays(PriorityTier.MEDIUM, DEFAULT_FAIRNESS_CONFIG)).toBe(14);
      expect(resolveHorizonDays(PriorityTier.HIGH, DEFAULT_FAIRNESS_CONFIG)).toBe(7);
    });
  });

  describe('partitionDailyReservedSlots', () => {
    it('deterministically marks the last ceil(N * 40%) enabled slots as RESERVED', () => {
      const slots = Array.from({ length: 10 }, (_, idx) => ({
        isoDateTime: `2026-11-20T${String(8 + idx).padStart(2, '0')}:00:00.000-04:00`,
      }));

      const { reservedIsoSet, reservedCount } = partitionDailyReservedSlots(slots, 40);

      expect(reservedCount).toBe(4);
      expect(reservedIsoSet.size).toBe(4);
      expect(reservedIsoSet.has(slots[5].isoDateTime)).toBe(false);
      expect(reservedIsoSet.has(slots[6].isoDateTime)).toBe(true);
      expect(reservedIsoSet.has(slots[9].isoDateTime)).toBe(true);
    });

    it('returns 0 reserved slots when N <= 1 and respects maxDailyConsultations cap', () => {
      const single = [{ isoDateTime: '2026-11-20T08:00:00.000-04:00' }];
      expect(partitionDailyReservedSlots(single, 40).reservedCount).toBe(0);

      const slots = Array.from({ length: 10 }, (_, idx) => ({
        isoDateTime: `2026-11-20T${String(8 + idx).padStart(2, '0')}:00:00.000-04:00`,
      }));
      const capped = partitionDailyReservedSlots(slots, 40, 5);
      expect(capped.reservedCount).toBe(2);
      expect(capped.reservedIsoSet.has(slots[8].isoDateTime)).toBe(true);
      expect(capped.reservedIsoSet.has(slots[9].isoDateTime)).toBe(true);
    });
  });

  describe('isReservedPoolReleased', () => {
    it('keeps RESERVED locked at exact 48h00m and releases at 47h59m', () => {
      const exact48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      const under48h = new Date(now.getTime() + (47 * 60 + 59) * 60 * 1000);

      expect(isReservedPoolReleased(exact48h, now, 48)).toBe(false);
      expect(isReservedPoolReleased(under48h, now, 48)).toBe(true);
    });
  });

  describe('computeAffiliateFairnessMetrics', () => {
    it('ignores CANCELLED, REJECTED, and medical follow-ups in counts', () => {
      const history: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-11-02T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-03T14:00:00.000Z',
          status: EventualityStatus.CANCELLED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-04T14:00:00.000Z',
          status: EventualityStatus.REJECTED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-05T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: true,
        },
      ];

      const metrics = computeAffiliateFairnessMetrics(history, now, DEFAULT_FAIRNESS_CONFIG);

      expect(metrics.count90d).toBe(1);
      expect(metrics.monthlyCount).toBe(1);
      expect(metrics.activeFutureCount).toBe(0);
      expect(metrics.priorityTier).toBe(PriorityTier.LOW);
    });

    it('treats past unclosed SCHEDULED appointments without penalty', () => {
      const history: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-11-01T14:00:00.000Z',
          status: EventualityStatus.SCHEDULED,
          isMedicalFollowUp: false,
        },
      ];

      const metrics = computeAffiliateFairnessMetrics(history, now, DEFAULT_FAIRNESS_CONFIG);

      expect(metrics.activeFutureCount).toBe(0);
      expect(metrics.count90d).toBe(1);
    });
  });

  describe('evaluateFairnessBooking', () => {
    it('blocks when affiliate already has 1 active future SCHEDULED consultation and returns nextOpeningDate', () => {
      const history: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-11-15T14:00:00.000Z',
          status: EventualityStatus.SCHEDULED,
          isMedicalFollowUp: false,
        },
      ];

      const result = evaluateFairnessBooking({
        history,
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });

      expect(result.allowed).toBe(false);
      expect(result.nextOpeningDate).toBe('2026-11-16');
    });

    it('blocks when monthly cap (2) in target month is reached and returns first day of next month', () => {
      const history: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-11-02T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-06T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
      ];

      const result = evaluateFairnessBooking({
        history,
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });

      expect(result.allowed).toBe(false);
      expect(result.nextOpeningDate).toBe('2026-12-01');
    });

    it('enforces horizon per tier (MEDIUM 14d blocks 20d out; LOW 30d allows 20d out)', () => {
      const mediumHistory: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-09-20T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-10-10T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
      ];

      const blockedMedium = evaluateFairnessBooking({
        history: mediumHistory,
        now,
        scheduledAt: '2026-11-30T14:00:00.000Z', // +20 days
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });

      expect(blockedMedium.allowed).toBe(false);
      expect(blockedMedium.priorityTier).toBe(PriorityTier.MEDIUM);
      expect(blockedMedium.nextOpeningDate).toBe('2026-11-16');

      const allowedLow = evaluateFairnessBooking({
        history: [],
        now,
        scheduledAt: '2026-11-30T14:00:00.000Z', // +20 days
        slotInReservedBlock: true,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });

      expect(allowedLow.allowed).toBe(true);
      expect(allowedLow.priorityTier).toBe(PriorityTier.LOW);
      expect(allowedLow.bookingPool).toBe(BookingPool.RESERVED);
    });

    it('blocks RESERVED slot >=48h for MEDIUM/HIGH and allows it when <48h (GENERAL)', () => {
      const mediumHistory: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-09-20T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-10-10T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
      ];

      const blockedReserved = evaluateFairnessBooking({
        history: mediumHistory,
        now,
        scheduledAt: '2026-11-13T14:00:00.000Z', // +72h
        slotInReservedBlock: true,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(blockedReserved.allowed).toBe(false);
      expect(blockedReserved.nextOpeningDate).toBe('2026-11-11');

      const releasedReserved = evaluateFairnessBooking({
        history: mediumHistory,
        now,
        scheduledAt: '2026-11-12T13:00:00.000Z', // +47h
        slotInReservedBlock: true,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(releasedReserved.allowed).toBe(true);
      expect(releasedReserved.bookingPool).toBe(BookingPool.GENERAL);
    });

    it('exempts medical follow-up from caps, horizon, and reserved pool', () => {
      const heavyHistory: AffiliateConsultationRecord[] = [
        {
          admissionDate: '2026-11-02T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-04T14:00:00.000Z',
          status: EventualityStatus.CLOSED,
          isMedicalFollowUp: false,
        },
        {
          admissionDate: '2026-11-18T14:00:00.000Z',
          status: EventualityStatus.SCHEDULED,
          isMedicalFollowUp: false,
        },
      ];

      const followUp = evaluateFairnessBooking({
        history: heavyHistory,
        now,
        scheduledAt: '2026-12-20T14:00:00.000Z',
        slotInReservedBlock: true,
        bookingChannel: BookingChannel.BACKOFFICE,
        isMedicalFollowUp: true,
        config: DEFAULT_FAIRNESS_CONFIG,
      });

      expect(followUp.allowed).toBe(true);
      expect(followUp.bookingPool).toBe(BookingPool.GENERAL);
    });

    it('rejects override outside BACKOFFICE and requires permission + >=10-char reason in BACKOFFICE', () => {
      const whatsappOverride = evaluateFairnessBooking({
        history: [],
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
        overrideFairness: true,
        fairnessOverrideReason: 'Autorizado por gerencia clínica',
        hasOverridePermission: true,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(whatsappOverride.allowed).toBe(false);

      const noPerm = evaluateFairnessBooking({
        history: [],
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.BACKOFFICE,
        isMedicalFollowUp: false,
        overrideFairness: true,
        fairnessOverrideReason: 'Autorizado por gerencia clínica',
        hasOverridePermission: false,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(noPerm.allowed).toBe(false);
      expect(noPerm.isPermissionError).toBe(true);

      const shortReason = evaluateFairnessBooking({
        history: [],
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: false,
        bookingChannel: BookingChannel.BACKOFFICE,
        isMedicalFollowUp: false,
        overrideFairness: true,
        fairnessOverrideReason: 'Corto',
        hasOverridePermission: true,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(shortReason.allowed).toBe(false);

      const validOverride = evaluateFairnessBooking({
        history: [
          {
            admissionDate: '2026-11-15T14:00:00.000Z',
            status: EventualityStatus.SCHEDULED,
            isMedicalFollowUp: false,
          },
        ],
        now,
        scheduledAt: '2026-11-18T14:00:00.000Z',
        slotInReservedBlock: true,
        bookingChannel: BookingChannel.BACKOFFICE,
        isMedicalFollowUp: false,
        overrideFairness: true,
        fairnessOverrideReason: 'Paciente requiere evaluación urgente autorizada',
        hasOverridePermission: true,
        config: DEFAULT_FAIRNESS_CONFIG,
      });
      expect(validOverride.allowed).toBe(true);
      expect(validOverride.overrideApplied).toBe(true);
      expect(validOverride.bookingPool).toBe(BookingPool.GENERAL);
    });
  });
});
