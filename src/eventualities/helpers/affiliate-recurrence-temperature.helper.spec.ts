import { describe, expect, it } from 'vitest';
import {
  buildProjectedCoverageSnapshot,
  calculateAffiliateTemperature,
  calculateCoverageUtilizationPct,
  mapCoveragePeriodToSnapshot,
  resolveEffectiveCoverageSnapshot,
} from './affiliate-recurrence-temperature.helper';

describe('affiliate-recurrence-temperature.helper', () => {
  describe('calculateCoverageUtilizationPct', () => {
    it('returns 0 when initial coverage is 0 or negative', () => {
      expect(calculateCoverageUtilizationPct(0, 100, 50)).toBe(0);
      expect(calculateCoverageUtilizationPct(-10, 50, 0)).toBe(0);
    });

    it('sums consumed and reserved coverage and caps at 100', () => {
      expect(calculateCoverageUtilizationPct(1000, 250, 100)).toBe(35);
      expect(calculateCoverageUtilizationPct(1000, 900, 300)).toBe(100);
    });
  });

  describe('calculateAffiliateTemperature', () => {
    it('returns COLD (0) when affiliate has no eventualities or usage', () => {
      const result = calculateAffiliateTemperature({
        recent90dCount: 0,
        activePeriodCount: 0,
        utilizationPct: 0,
        initialCoverage: 1000,
        consumedCoverage: 0,
        reservedCoverage: 0,
        totalValidEventualities: 0,
      });

      expect(result.level).toBe('COLD');
      expect(result.score).toBe(0);
      expect(result.label).toBe('Bajo');
      expect(result.reasons).toEqual(['Sin eventualidades registradas en el período activo']);
    });

    it('returns WARM for moderate recent frequency and medium utilization', () => {
      const result = calculateAffiliateTemperature({
        recent90dCount: 1,
        activePeriodCount: 2,
        utilizationPct: 45,
        initialCoverage: 1000,
        consumedCoverage: 450,
        reservedCoverage: 0,
        totalValidEventualities: 2,
      });

      expect(result.level).toBe('WARM');
      expect(result.score).toBe(31); // 10 + 5 + 16
      expect(result.label).toBe('Moderado');
      expect(result.breakdown).toEqual({
        recent90dScore: 10,
        periodFrequencyScore: 5,
        utilizationScore: 16,
      });
    });

    it('returns HOT for recurrent 90d visits with medium-high utilization', () => {
      const result = calculateAffiliateTemperature({
        recent90dCount: 3,
        activePeriodCount: 4,
        utilizationPct: 50,
        initialCoverage: 1000,
        consumedCoverage: 400,
        reservedCoverage: 100,
        totalValidEventualities: 4,
      });

      expect(result.level).toBe('HOT');
      expect(result.score).toBe(62); // 34 + 12 + 16
      expect(result.label).toBe('Recurrente');
    });

    it('returns CRITICAL when score >= 75', () => {
      const result = calculateAffiliateTemperature({
        recent90dCount: 4,
        activePeriodCount: 7,
        utilizationPct: 85,
        initialCoverage: 2000,
        consumedCoverage: 1500,
        reservedCoverage: 200,
        totalValidEventualities: 7,
      });

      expect(result.level).toBe('CRITICAL');
      expect(result.score).toBe(100);
      expect(result.label).toBe('Crítico');
    });

    it('applies safeguard rule when utilization >= 90% with at least 1 valid eventuality', () => {
      const result = calculateAffiliateTemperature({
        recent90dCount: 1,
        activePeriodCount: 1,
        utilizationPct: 92,
        initialCoverage: 1000,
        consumedCoverage: 920,
        reservedCoverage: 0,
        totalValidEventualities: 1,
      });

      expect(result.level).toBe('CRITICAL');
      expect(result.score).toBe(75); // raw 45 -> clamped to 75
    });
  });

  describe('coverage snapshots', () => {
    it('creates a projected snapshot when no materialized period exists', () => {
      const snapshot = buildProjectedCoverageSnapshot(1500, '2026-01-15', '2027-01-15');
      expect(snapshot).toEqual({
        id: null,
        periodNumber: 1,
        startDate: '2026-01-15',
        expirationDate: '2027-01-15',
        status: 'PROJECTED',
        initialCoverage: 1500,
        consumedCoverage: 0,
        reservedCoverage: 0,
        remainingCoverage: 1500,
        utilizationPct: 0,
        isProjected: true,
      });
    });

    it('prefers ACTIVE period over CLOSED periods and fallback', () => {
      const closed = mapCoveragePeriodToSnapshot({
        id: 'p-1',
        periodNumber: 1,
        startDate: '2025-01-01',
        expirationDate: '2026-01-01',
        status: 'CLOSED',
        initialCoverage: 1000,
        consumedCoverage: 400,
        reservedCoverage: 0,
        remainingCoverage: 600,
      });
      const active = mapCoveragePeriodToSnapshot({
        id: 'p-2',
        periodNumber: 2,
        startDate: '2026-01-01',
        expirationDate: '2027-01-01',
        status: 'ACTIVE',
        initialCoverage: 1200,
        consumedCoverage: 300,
        reservedCoverage: 100,
        remainingCoverage: 800,
      });

      const resolved = resolveEffectiveCoverageSnapshot([closed, active], 1200);
      expect(resolved.id).toBe('p-2');
      expect(resolved.utilizationPct).toBe(33.3);
    });
  });
});
