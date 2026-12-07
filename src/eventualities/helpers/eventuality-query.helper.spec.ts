import { describe, expect, it, vi } from 'vitest';
import { SelectQueryBuilder } from 'typeorm';
import { FindEventualitiesDto } from '../dto/find-eventualities.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { applyEventualityListFilters, parseStatusListQuery } from './eventuality-query.helper';

describe('eventuality-query.helper', () => {
  describe('parseStatusListQuery', () => {
    it('returns undefined for empty or nullish inputs', () => {
      expect(parseStatusListQuery(undefined)).toBeUndefined();
      expect(parseStatusListQuery(null)).toBeUndefined();
      expect(parseStatusListQuery('')).toBeUndefined();
      expect(parseStatusListQuery('  ,  ')).toBeUndefined();
    });

    it('parses CSV strings and deduplicates tokens', () => {
      expect(parseStatusListQuery('REJECTED, CANCELLED, REJECTED')).toEqual([
        'REJECTED',
        'CANCELLED',
      ]);
    });

    it('flattens arrays containing CSV items', () => {
      expect(parseStatusListQuery(['CLOSED,REJECTED', 'CANCELLED'])).toEqual([
        'CLOSED',
        'REJECTED',
        'CANCELLED',
      ]);
    });
  });

  describe('applyEventualityListFilters', () => {
    it('applies statuses IN, excludeStatuses NOT IN, and search clauses', () => {
      const andWhere = vi.fn().mockReturnThis();
      const qb = { andWhere } as unknown as SelectQueryBuilder<Eventuality>;

      const query: FindEventualitiesDto = {
        type: EventualityType.EMERGENCY,
        statuses: [EventualityStatus.REJECTED, EventualityStatus.CANCELLED],
        excludeStatuses: [EventualityStatus.CLOSED],
        search: '  Juan Pérez  ',
      };

      applyEventualityListFilters(qb, query);

      expect(andWhere).toHaveBeenCalledWith('e.type = :type', {
        type: EventualityType.EMERGENCY,
      });
      expect(andWhere).toHaveBeenCalledWith('e.status IN (:...statuses)', {
        statuses: [EventualityStatus.REJECTED, EventualityStatus.CANCELLED],
      });
      expect(andWhere).toHaveBeenCalledWith('e.status NOT IN (:...excludeStatuses)', {
        excludeStatuses: [EventualityStatus.CLOSED],
      });
      expect(andWhere).toHaveBeenCalledWith(
        '(e.claimNumber ILIKE :search OR p.name ILIKE :search OR p.identityCard ILIKE :search OR e.clinicName ILIKE :search)',
        { search: '%Juan Pérez%' },
      );
    });
  });
});
