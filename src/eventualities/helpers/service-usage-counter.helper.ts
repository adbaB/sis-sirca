import { EntityManager } from 'typeorm';
import { PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { ExtractionStatus } from '../entities/eventuality-extraction-detail.entity';
import { resolveFrequencyPeriodWindow } from './service-frequency-limit.helper';

const AMBULATORY_TYPES = [EventualityType.APS, EventualityType.CONSULTATION, EventualityType.STUDY];
const EXCLUDED_STATUSES = [EventualityStatus.CANCELLED, EventualityStatus.REJECTED];

interface RawServiceUsageRow {
  readonly eventualityId?: string | null;
  readonly directServiceId?: string | null;
  readonly detailServiceId?: string | null;
}

/**
 * Cuenta los usos de un servicio médico por afiliación para evaluar límites de frecuencia.
 * MONTHLY: mes calendario (Caracas). ANNUAL: período de cobertura indicado.
 */
export async function countServiceUsage(
  em: EntityManager,
  contractPersonId: string,
  coveragePeriodId: string | null,
  medicalServiceId: string,
  limitType: PlanServiceLimitType,
): Promise<number> {
  const evtRepo = em.getRepository(Eventuality);
  if (typeof evtRepo.createQueryBuilder !== 'function') {
    return 0;
  }

  const qb = evtRepo
    .createQueryBuilder('e')
    .where('e.contractPersonId = :contractPersonId', { contractPersonId })
    .andWhere('e.type IN (:...types)', { types: AMBULATORY_TYPES })
    .andWhere('e.status NOT IN (:...excludedStatuses)', { excludedStatuses: EXCLUDED_STATUSES })
    .andWhere(
      `(e.medicalServiceId = :srvId OR EXISTS (
        SELECT 1 FROM eventuality_extraction_details eed
        WHERE eed.eventuality_id = e.id
          AND eed.medical_service_id = :srvId
          AND eed.status != :removedStatus
      ))`,
      { srvId: medicalServiceId, removedStatus: ExtractionStatus.REMOVED },
    );

  if (limitType === PlanServiceLimitType.MONTHLY) {
    const window = resolveFrequencyPeriodWindow(PlanServiceLimitType.MONTHLY);
    if (window) {
      qb.andWhere('e.createdAt BETWEEN :start AND :end', { start: window.start, end: window.end });
    }
  } else if (limitType === PlanServiceLimitType.ANNUAL) {
    if (!coveragePeriodId) return 0;
    qb.andWhere('e.coveragePeriodId = :coveragePeriodId', { coveragePeriodId });
  }

  return qb.getCount();
}

/**
 * Acumula conteos únicos de eventualidades por servicio a partir de filas proyectadas.
 * Evita doble conteo cuando una eventualidad referencia el mismo servicio en cabecera y detalle.
 */
export function aggregateServiceUsageRows(
  rows: readonly RawServiceUsageRow[],
  targetServiceIds: ReadonlySet<string>,
): Map<string, number> {
  const seenByService = new Map<string, Set<string>>();
  for (const id of targetServiceIds) {
    seenByService.set(id, new Set<string>());
  }

  for (const row of rows) {
    const evtId = row.eventualityId;
    if (!evtId) continue;
    if (row.directServiceId && targetServiceIds.has(row.directServiceId)) {
      seenByService.get(row.directServiceId)?.add(evtId);
    }
    if (row.detailServiceId && targetServiceIds.has(row.detailServiceId)) {
      seenByService.get(row.detailServiceId)?.add(evtId);
    }
  }

  const counts = new Map<string, number>();
  for (const [serviceId, evtIds] of seenByService.entries()) {
    counts.set(serviceId, evtIds.size);
  }
  return counts;
}

/**
 * Cuenta en lote los usos de un conjunto de servicios bajo el mismo tipo de ventana (MONTHLY o ANNUAL),
 * evitando consultas N+1 al resolver beneficios de un plan completo.
 */
export async function countServicesUsageByWindow(
  em: EntityManager,
  contractPersonId: string,
  coveragePeriodId: string | null,
  medicalServiceIds: readonly string[],
  limitType: PlanServiceLimitType.MONTHLY | PlanServiceLimitType.ANNUAL,
): Promise<Map<string, number>> {
  const uniqueIds = Array.from(new Set(medicalServiceIds.filter(Boolean)));
  const zeroMap = new Map<string, number>(uniqueIds.map((id) => [id, 0]));
  if (uniqueIds.length === 0) return zeroMap;
  if (limitType === PlanServiceLimitType.ANNUAL && !coveragePeriodId) return zeroMap;

  const evtRepo = em.getRepository(Eventuality);
  if (typeof evtRepo.createQueryBuilder !== 'function') {
    return zeroMap;
  }

  const qb = evtRepo
    .createQueryBuilder('e')
    .leftJoin(
      'e.extractionDetails',
      'eed',
      'eed.medicalServiceId IN (:...serviceIds) AND eed.status != :removedStatus',
      { serviceIds: uniqueIds, removedStatus: ExtractionStatus.REMOVED },
    )
    .select('e.id', 'eventualityId')
    .addSelect('e.medicalServiceId', 'directServiceId')
    .addSelect('eed.medicalServiceId', 'detailServiceId')
    .where('e.contractPersonId = :contractPersonId', { contractPersonId })
    .andWhere('e.type IN (:...types)', { types: AMBULATORY_TYPES })
    .andWhere('e.status NOT IN (:...excludedStatuses)', { excludedStatuses: EXCLUDED_STATUSES })
    .andWhere('(e.medicalServiceId IN (:...serviceIds) OR eed.medicalServiceId IS NOT NULL)', {
      serviceIds: uniqueIds,
    });

  if (limitType === PlanServiceLimitType.MONTHLY) {
    const window = resolveFrequencyPeriodWindow(PlanServiceLimitType.MONTHLY);
    if (window) {
      qb.andWhere('e.createdAt BETWEEN :start AND :end', { start: window.start, end: window.end });
    }
  } else {
    qb.andWhere('e.coveragePeriodId = :coveragePeriodId', { coveragePeriodId });
  }

  const rows = await qb.getRawMany<RawServiceUsageRow>();
  return aggregateServiceUsageRows(rows, new Set(uniqueIds));
}
