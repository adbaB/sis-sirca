import { EntityManager, type SelectQueryBuilder } from 'typeorm';
import { Eventuality } from '../entities/eventuality.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';

/**
 * Excluye interconsultas internas asignadas a un médico dentro de la misma eventualidad APS
 * cuando Operaciones consulta solicitudes pendientes de derivación externa.
 */
export function applyExcludeInternalInterconsultations(
  qb: SelectQueryBuilder<EventualityServiceRequest>,
): void {
  qb.andWhere('(sr.requestType != :consultationType OR sr.assignedDoctorId IS NULL)', {
    consultationType: ServiceRequestType.CONSULTATION,
  });
}

/**
 * Adjunta el conteo de solicitudes externas pendientes (`pendingExternalRequestsCount`)
 * a una lista de eventualidades APS sin incurrir en consultas N+1.
 */
export async function attachPendingExternalRequestsCount(
  em: EntityManager,
  items: readonly Eventuality[],
): Promise<void> {
  if (items.length === 0) return;
  const ids = items.map((e) => e.id);
  const rows = await em
    .getRepository(EventualityServiceRequest)
    .createQueryBuilder('sr')
    .select('sr.eventualityId', 'eventualityId')
    .addSelect('COUNT(*)', 'cnt')
    .where('sr.eventualityId IN (:...ids)', { ids })
    .andWhere('sr.status = :status', { status: ServiceRequestStatus.PENDING })
    .andWhere('(sr.requestType != :consultationType OR sr.assignedDoctorId IS NULL)', {
      consultationType: ServiceRequestType.CONSULTATION,
    })
    .groupBy('sr.eventualityId')
    .getRawMany<{ eventualityId: string; cnt: string }>();

  const countMap = new Map(rows.map((r) => [r.eventualityId, Number.parseInt(r.cnt, 10) || 0]));
  for (const item of items) {
    (item as Eventuality & { pendingExternalRequestsCount?: number }).pendingExternalRequestsCount =
      countMap.get(item.id) ?? 0;
  }
}
