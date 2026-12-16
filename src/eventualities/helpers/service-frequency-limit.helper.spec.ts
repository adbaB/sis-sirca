import { describe, expect, it } from 'vitest';
import { PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { EventualityType } from '../entities/eventuality.entity';
import {
  buildServiceUsageSummary,
  evaluateServiceFrequencyLimit,
  isEventualityTypeSubjectToFrequencyLimit,
  resolveFrequencyPeriodWindow,
  validateServiceFrequencyOverride,
} from './service-frequency-limit.helper';

describe('service-frequency-limit.helper', () => {
  describe('isEventualityTypeSubjectToFrequencyLimit', () => {
    it('returns true only for ambulatory types APS, CONSULTATION, and STUDY', () => {
      expect(isEventualityTypeSubjectToFrequencyLimit(EventualityType.APS)).toBe(true);
      expect(isEventualityTypeSubjectToFrequencyLimit(EventualityType.CONSULTATION)).toBe(true);
      expect(isEventualityTypeSubjectToFrequencyLimit(EventualityType.STUDY)).toBe(true);
    });

    it('exempts EMERGENCY and HOSPITALIZATION strictly', () => {
      expect(isEventualityTypeSubjectToFrequencyLimit(EventualityType.EMERGENCY)).toBe(false);
      expect(isEventualityTypeSubjectToFrequencyLimit(EventualityType.HOSPITALIZATION)).toBe(false);
    });
  });

  describe('resolveFrequencyPeriodWindow', () => {
    it('resolves Caracas calendar month window for MONTHLY limit', () => {
      const ref = new Date('2026-11-15T14:00:00-04:00');
      const window = resolveFrequencyPeriodWindow(PlanServiceLimitType.MONTHLY, ref);
      expect(window).not.toBeNull();
      expect(window!.start.toISOString()).toBe('2026-11-01T04:00:00.000Z');
      expect(window!.end.getUTCMonth()).toBe(11); // Dec 1 UTC 03:59:59.999Z
    });

    it('returns null for ANNUAL and UNLIMITED limits', () => {
      expect(resolveFrequencyPeriodWindow(PlanServiceLimitType.ANNUAL)).toBeNull();
      expect(resolveFrequencyPeriodWindow(PlanServiceLimitType.UNLIMITED)).toBeNull();
    });
  });

  describe('evaluateServiceFrequencyLimit', () => {
    it('allows UNLIMITED or null limitQuantity regardless of usedCount', () => {
      expect(
        evaluateServiceFrequencyLimit({
          eventualityType: EventualityType.CONSULTATION,
          limitType: PlanServiceLimitType.UNLIMITED,
          limitQuantity: null,
          usedCount: 99,
        }),
      ).toEqual({ allowed: true, remaining: null });
    });

    it('blocks MONTHLY and ANNUAL when usedCount >= limitQuantity in ambulatory types', () => {
      const monthlyRes = evaluateServiceFrequencyLimit({
        eventualityType: EventualityType.STUDY,
        limitType: PlanServiceLimitType.MONTHLY,
        limitQuantity: 2,
        usedCount: 2,
        serviceName: 'Eco Abdominal',
      });
      expect(monthlyRes.allowed).toBe(false);
      if (!monthlyRes.allowed && 'reason' in monthlyRes) {
        expect(monthlyRes.usedCount).toBe(2);
        expect(monthlyRes.limitQuantity).toBe(2);
        expect(monthlyRes.reason).toContain('mensual');
        expect(monthlyRes.reason).toContain('2/2');
      }

      const annualRes = evaluateServiceFrequencyLimit({
        eventualityType: EventualityType.APS,
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 1,
        usedCount: 1,
      });
      expect(annualRes.allowed).toBe(false);
      if (!annualRes.allowed && 'reason' in annualRes) {
        expect(annualRes.reason).toContain('anual');
      }
    });

    it('allows and computes remaining when usedCount < limitQuantity', () => {
      expect(
        evaluateServiceFrequencyLimit({
          eventualityType: EventualityType.CONSULTATION,
          limitType: PlanServiceLimitType.MONTHLY,
          limitQuantity: 3,
          usedCount: 1,
        }),
      ).toEqual({ allowed: true, remaining: 2 });
    });

    it('never blocks EMERGENCY or HOSPITALIZATION even when limitQuantity is exhausted', () => {
      for (const type of [EventualityType.EMERGENCY, EventualityType.HOSPITALIZATION]) {
        expect(
          evaluateServiceFrequencyLimit({
            eventualityType: type,
            limitType: PlanServiceLimitType.ANNUAL,
            limitQuantity: 1,
            usedCount: 5,
          }),
        ).toEqual({ allowed: true, remaining: null });
      }
    });
  });

  describe('validateServiceFrequencyOverride', () => {
    it('authorizes override with override:service-limits or manage:eventualities and non-empty reason', () => {
      const res = validateServiceFrequencyOverride({
        userPermissions: ['override:service-limits'],
        overrideFrequencyLimit: true,
        frequencyOverrideReason: 'Autorizado por Dirección Médica',
      });
      expect(res.authorized).toBe(true);
      if (res.authorized) {
        expect(res.note).toContain('Autorizado por Dirección Médica');
      }
    });

    it('rejects override when permission is missing', () => {
      const res = validateServiceFrequencyOverride({
        userPermissions: ['create:eventualities'],
        overrideFrequencyLimit: true,
        frequencyOverrideReason: 'Urgencia clínica',
      });
      expect(res.authorized).toBe(false);
      if (!res.authorized && 'isPermissionError' in res) {
        expect(res.isPermissionError).toBe(true);
      }
    });

    it('rejects override when reason is blank', () => {
      const res = validateServiceFrequencyOverride({
        userPermissions: ['manage:eventualities'],
        overrideFrequencyLimit: true,
        frequencyOverrideReason: '   ',
      });
      expect(res.authorized).toBe(false);
      if (!res.authorized && 'isPermissionError' in res) {
        expect(res.isPermissionError).toBe(false);
      }
    });
  });

  describe('buildServiceUsageSummary', () => {
    it('reports no remaining and not exceeded for UNLIMITED', () => {
      expect(
        buildServiceUsageSummary({
          limitType: PlanServiceLimitType.UNLIMITED,
          limitQuantity: null,
          usedCount: 7,
        }),
      ).toEqual({ usedCount: 7, remainingCount: null, isLimitExceeded: false });
    });

    it('reports remaining when below the limit', () => {
      expect(
        buildServiceUsageSummary({
          limitType: PlanServiceLimitType.MONTHLY,
          limitQuantity: 3,
          usedCount: 1,
        }),
      ).toEqual({ usedCount: 1, remainingCount: 2, isLimitExceeded: false });
    });

    it('marks exceeded when used equals or surpasses the limit', () => {
      const atLimit = buildServiceUsageSummary({
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 2,
        usedCount: 2,
      });
      const over = buildServiceUsageSummary({
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 2,
        usedCount: 5,
      });
      expect(atLimit).toEqual({ usedCount: 2, remainingCount: 0, isLimitExceeded: true });
      expect(over.remainingCount).toBe(0);
      expect(over.isLimitExceeded).toBe(true);
    });
  });
});
