import { SelectQueryBuilder } from 'typeorm';
import { getCaracasNow } from '../../common/utils/date.util';
import { FindContractAffiliateEventualitiesDto } from '../dto/find-contract-affiliate-eventualities.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityStatus } from '../enums/eventuality.enum';
import {
  RawAffiliateAggregateRow,
  RawPeriodCountRow,
} from './contract-eventuality-overview-mapper.helper';

export const OVERVIEW_EXCLUDED_STATUSES: readonly EventualityStatus[] = [
  EventualityStatus.CANCELLED,
  EventualityStatus.REJECTED,
];

export const OVERVIEW_INACTIVE_STATUSES: readonly EventualityStatus[] = [
  EventualityStatus.CLOSED,
  EventualityStatus.CANCELLED,
  EventualityStatus.REJECTED,
];

export function buildAffiliateAggregateQuery(
  qb: SelectQueryBuilder<Eventuality>,
  cpIds: readonly string[],
): SelectQueryBuilder<Eventuality> {
  const cutoff90d = getCaracasNow().minus({ days: 90 }).startOf('day').toJSDate();
  return qb
    .select('e.contract_person_id', 'contract_person_id')
    .addSelect('COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded))::int', 'total_valid')
    .addSelect('COUNT(*) FILTER (WHERE e.status NOT IN (:...inactive))::int', 'active_count')
    .addSelect('COUNT(*) FILTER (WHERE e.status = :closedStatus)::int', 'closed_count')
    .addSelect(
      'COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.created_at >= :cutoff90d)::int',
      'recent_90d_count',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.type = 'EMERGENCY')::int`,
      'emergency_count',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.type = 'HOSPITALIZATION')::int`,
      'hospitalization_count',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.type = 'APS')::int`,
      'aps_count',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.type = 'CONSULTATION')::int`,
      'consultation_count',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE e.status NOT IN (:...excluded) AND e.type = 'STUDY')::int`,
      'study_count',
    )
    .addSelect(
      'COALESCE(SUM(CASE WHEN e.status NOT IN (:...excluded) THEN e.total_cost ELSE 0 END), 0)::numeric',
      'total_cost',
    )
    .addSelect(
      'COALESCE(SUM(CASE WHEN e.status NOT IN (:...excluded) THEN e.total_coverage_deducted ELSE 0 END), 0)::numeric',
      'total_coverage_deducted',
    )
    .addSelect(
      'COALESCE(SUM(CASE WHEN e.status NOT IN (:...excluded) THEN e.reserved_coverage_amount ELSE 0 END), 0)::numeric',
      'total_reserved_amount',
    )
    .addSelect(
      'MAX(CASE WHEN e.status NOT IN (:...excluded) THEN e.created_at ELSE NULL END)',
      'last_eventuality_at',
    )
    .where('e.contract_person_id IN (:...cpIds)', { cpIds })
    .andWhere('e.deleted_at IS NULL')
    .setParameters({
      excluded: OVERVIEW_EXCLUDED_STATUSES,
      inactive: OVERVIEW_INACTIVE_STATUSES,
      closedStatus: EventualityStatus.CLOSED,
      cutoff90d,
    })
    .groupBy('e.contract_person_id');
}

export function buildActivePeriodCountQuery(
  qb: SelectQueryBuilder<Eventuality>,
  activePeriodIds: readonly string[],
): SelectQueryBuilder<Eventuality> {
  return qb
    .select('e.coverage_period_id', 'coverage_period_id')
    .addSelect('COUNT(*)::int', 'total_valid')
    .where('e.coverage_period_id IN (:...activePeriodIds)', { activePeriodIds })
    .andWhere('e.status NOT IN (:...excluded)', { excluded: OVERVIEW_EXCLUDED_STATUSES })
    .andWhere('e.deleted_at IS NULL')
    .groupBy('e.coverage_period_id');
}

export function applyAffiliateEventualityFilters(
  qb: SelectQueryBuilder<Eventuality>,
  contractPersonId: string,
  query: FindContractAffiliateEventualitiesDto,
): SelectQueryBuilder<Eventuality> {
  qb.leftJoinAndSelect('e.doctor', 'doctor')
    .leftJoinAndSelect('e.medicalService', 'medicalService')
    .leftJoinAndSelect('e.coveragePeriod', 'coveragePeriod')
    .where('e.contractPersonId = :contractPersonId', { contractPersonId });

  if (query.coveragePeriodId) {
    qb.andWhere('e.coveragePeriodId = :coveragePeriodId', {
      coveragePeriodId: query.coveragePeriodId,
    });
  }
  if (query.type) {
    qb.andWhere('e.type = :type', { type: query.type });
  }
  if (query.status) {
    qb.andWhere('e.status = :status', { status: query.status });
  } else if (query.scope === 'active') {
    qb.andWhere('e.status NOT IN (:...inactiveStatuses)', {
      inactiveStatuses: OVERVIEW_INACTIVE_STATUSES,
    });
  } else if (query.scope === 'closed') {
    qb.andWhere('e.status = :closedStatus', { closedStatus: EventualityStatus.CLOSED });
  } else if (query.scope === 'cancelled') {
    qb.andWhere('e.status IN (:...excludedStatuses)', {
      excludedStatuses: OVERVIEW_EXCLUDED_STATUSES,
    });
  }

  if (query.search && query.search.length > 0) {
    const search = `%${query.search}%`;
    qb.andWhere(
      '(e.claimNumber ILIKE :search OR e.clinicName ILIKE :search OR medicalService.name ILIKE :search)',
      { search },
    );
  }

  return qb.orderBy('e.createdAt', 'DESC');
}

export type { RawAffiliateAggregateRow, RawPeriodCountRow };
