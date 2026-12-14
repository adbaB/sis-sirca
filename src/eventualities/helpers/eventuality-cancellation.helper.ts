import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { TreatmentApplicationOrderStatus } from '../../nursing/entities/treatment-application-order.entity';
import {
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityStatus } from '../enums/eventuality.enum';

/**
 * Estados previos a facturación en los que se permite anular una eventualidad.
 */
export const CANCELLABLE_EVENTUALITY_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.PENDING_APPROVAL,
  EventualityStatus.DOCTOR_QUEUE,
  EventualityStatus.SCHEDULED,
  EventualityStatus.CLINIC_PROCESS,
]);

/**
 * Estados de órdenes de enfermería que impiden anular la eventualidad por existir aplicación clínica.
 */
export const BLOCKING_NURSING_ORDER_STATUSES: ReadonlySet<TreatmentApplicationOrderStatus> =
  new Set([TreatmentApplicationOrderStatus.IN_PROGRESS, TreatmentApplicationOrderStatus.APPLIED]);

export type CancellationInventoryDetailSnapshot = Pick<
  EventualityExtractionDetail,
  'status' | 'sourceType' | 'inventoryMovementId' | 'quantity' | 'returnedQuantity'
>;

export interface EventualityCancellationCheckInput {
  readonly status: EventualityStatus;
  readonly nursingOrderStatuses: readonly TreatmentApplicationOrderStatus[];
  readonly hasDispensedInventory: boolean;
}

/**
 * Indica si el estado de la eventualidad corresponde a una etapa previa a facturación.
 */
export function isCancellableEventualityStatus(status: EventualityStatus): boolean {
  return CANCELLABLE_EVENTUALITY_STATUSES.has(status);
}

/**
 * Detecta si existen insumos del inventario interno de SIRCA ya dispensados sin devolución completa.
 */
export function hasActiveDispensedInventory(
  details: ReadonlyArray<CancellationInventoryDetailSnapshot>,
): boolean {
  return details.some(
    (item) =>
      item.status !== ExtractionStatus.REMOVED &&
      item.sourceType === ExtractionSourceType.SIRCA_INVENTORY &&
      Boolean(item.inventoryMovementId) &&
      Number(item.returnedQuantity || 0) < Number(item.quantity || 0),
  );
}

/**
 * Valida las invariantes de dominio requeridas antes de anular una eventualidad.
 */
export function assertEventualityCancellable(input: EventualityCancellationCheckInput): void {
  if (!isCancellableEventualityStatus(input.status)) {
    throw new InvalidDomainOperationException(
      `Solo se pueden anular eventualidades en etapas previas a facturación (estado actual: ${input.status}).`,
    );
  }

  const hasBlockingNursing = input.nursingOrderStatuses.some((orderStatus) =>
    BLOCKING_NURSING_ORDER_STATUSES.has(orderStatus),
  );
  if (hasBlockingNursing) {
    throw new InvalidDomainOperationException(
      'No se puede anular la eventualidad porque ya posee órdenes de enfermería en curso o aplicadas.',
    );
  }

  if (input.hasDispensedInventory) {
    throw new InvalidDomainOperationException(
      'No se puede anular la eventualidad porque posee insumos de inventario SIRCA dispensados sin devolución completa.',
    );
  }
}
