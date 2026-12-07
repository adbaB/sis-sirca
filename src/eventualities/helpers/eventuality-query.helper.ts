import { SelectQueryBuilder } from 'typeorm';
import { FindEventualitiesDto } from '../dto/find-eventualities.dto';
import { Eventuality } from '../entities/eventuality.entity';

/**
 * Normaliza un parámetro de consulta de lista de estados (CSV o arreglo) en un arreglo limpio.
 */
export function parseStatusListQuery(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  const rawList = Array.isArray(value) ? value : [value];
  const tokens = rawList
    .flatMap((entry) => (typeof entry === 'string' ? entry.split(',') : []))
    .map((token) => token.trim())
    .filter(Boolean);

  return tokens.length > 0 ? Array.from(new Set(tokens)) : undefined;
}

/**
 * Aplica los filtros de búsqueda y estado sobre el QueryBuilder principal de eventualidades.
 * Asume alias `e` para `Eventuality`, `p` para `Person` y `cp` para `ContractPerson`.
 */
export function applyEventualityListFilters(
  qb: SelectQueryBuilder<Eventuality>,
  query: FindEventualitiesDto,
): SelectQueryBuilder<Eventuality> {
  if (query.type) {
    qb.andWhere('e.type = :type', { type: query.type });
  }

  if (query.status) {
    qb.andWhere('e.status = :status', { status: query.status });
  }

  if (query.statuses && query.statuses.length > 0) {
    qb.andWhere('e.status IN (:...statuses)', { statuses: query.statuses });
  }

  if (query.excludeStatuses && query.excludeStatuses.length > 0) {
    qb.andWhere('e.status NOT IN (:...excludeStatuses)', {
      excludeStatuses: query.excludeStatuses,
    });
  }

  if (query.personId) {
    qb.andWhere('e.personId = :personId', { personId: query.personId });
  }

  if (query.contractId) {
    qb.andWhere('cp.contractId = :contractId', { contractId: query.contractId });
  }

  if (query.claimNumber) {
    qb.andWhere('e.claimNumber ILIKE :claimNumber', {
      claimNumber: `%${query.claimNumber}%`,
    });
  }

  if (query.search && query.search.trim().length > 0) {
    const search = `%${query.search.trim()}%`;
    qb.andWhere(
      '(e.claimNumber ILIKE :search OR p.name ILIKE :search OR p.identityCard ILIKE :search OR e.clinicName ILIKE :search)',
      { search },
    );
  }

  return qb;
}
