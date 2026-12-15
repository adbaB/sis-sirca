import { describe, expect, it, vi } from 'vitest';
import { EntityManager } from 'typeorm';
import { PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import {
  aggregateServiceUsageRows,
  countServicesUsageByWindow,
} from './service-usage-counter.helper';

describe('service-usage-counter.helper', () => {
  describe('aggregateServiceUsageRows', () => {
    it('deduplicates same eventuality referenced in header and extraction detail', () => {
      const counts = aggregateServiceUsageRows(
        [
          { eventualityId: 'evt-1', directServiceId: 'srv-a', detailServiceId: 'srv-a' },
          { eventualityId: 'evt-1', directServiceId: 'srv-a', detailServiceId: 'srv-b' },
          { eventualityId: 'evt-2', directServiceId: null, detailServiceId: 'srv-a' },
          { eventualityId: 'evt-3', directServiceId: 'srv-other', detailServiceId: null },
        ],
        new Set(['srv-a', 'srv-b', 'srv-c']),
      );

      expect(counts.get('srv-a')).toBe(2);
      expect(counts.get('srv-b')).toBe(1);
      expect(counts.get('srv-c')).toBe(0);
    });
  });

  describe('countServicesUsageByWindow', () => {
    it('returns zeros without querying when ANNUAL has no active coveragePeriodId', async () => {
      const createQueryBuilder = vi.fn();
      const em = {
        getRepository: vi.fn(() => ({ createQueryBuilder })),
      } as unknown as EntityManager;

      const counts = await countServicesUsageByWindow(
        em,
        'cp-1',
        null,
        ['srv-1', 'srv-2'],
        PlanServiceLimitType.ANNUAL,
      );

      expect(createQueryBuilder).not.toHaveBeenCalled();
      expect(counts.get('srv-1')).toBe(0);
      expect(counts.get('srv-2')).toBe(0);
    });

    it('runs a single batched query for multiple MONTHLY services', async () => {
      const getRawMany = vi.fn().mockResolvedValue([
        { eventualityId: 'evt-1', directServiceId: 'srv-1', detailServiceId: null },
        { eventualityId: 'evt-2', directServiceId: null, detailServiceId: 'srv-1' },
        { eventualityId: 'evt-2', directServiceId: null, detailServiceId: 'srv-2' },
      ]);
      const qb = {
        leftJoin: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        addSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getRawMany,
      };
      const createQueryBuilder = vi.fn(() => qb);
      const em = {
        getRepository: vi.fn(() => ({ createQueryBuilder })),
      } as unknown as EntityManager;

      const counts = await countServicesUsageByWindow(
        em,
        'cp-1',
        null,
        ['srv-1', 'srv-2', 'srv-3'],
        PlanServiceLimitType.MONTHLY,
      );

      expect(createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(counts.get('srv-1')).toBe(2);
      expect(counts.get('srv-2')).toBe(1);
      expect(counts.get('srv-3')).toBe(0);
    });
  });
});
