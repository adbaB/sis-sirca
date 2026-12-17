import { EntityManager, In } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { getCaracasNow } from '../../common/utils/date.util';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { EventualityTreatmentItem } from '../../eventualities/entities/eventuality-treatment-item.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { allocateSequentialCode } from '../../inventory/helpers/inventory-code-generator.helper';
import { CreateTreatmentOrderItemDto } from '../dto/create-treatment-order.dto';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from '../entities/treatment-application-order-item.entity';

/**
 * Valida que todas las variantes vinculadas a ítems existan y estén activas.
 */
export async function assertOrderVariantsExistInTx(
  em: EntityManager,
  items: readonly CreateTreatmentOrderItemDto[],
): Promise<void> {
  const variantIds = Array.from(
    new Set(
      items
        .map((i) => i.inventoryVariantId)
        .filter((id): id is string => Boolean(id && id.length > 0)),
    ),
  );
  if (variantIds.length === 0) return;

  const found = await em.getRepository(InventoryProductVariant).find({
    where: { id: In(variantIds) },
    select: ['id', 'isActive'],
  });
  const foundMap = new Map(found.map((v) => [v.id, v]));
  for (const id of variantIds) {
    const variant = foundMap.get(id);
    if (!variant) {
      throw new EntityNotFoundException('InventoryProductVariant', id);
    }
    if (!variant.isActive) {
      throw new InvalidDomainOperationException(
        `La variante de inventario "${id}" está inactiva y no puede ordenarse.`,
      );
    }
  }
}

/**
 * Crea una orden `ORD-TRT-YYYY-NNNN` con sus ítems iniciales dentro de la transacción.
 */
export async function createTreatmentOrderWithItemsInTx(
  em: EntityManager,
  params: {
    readonly eventuality: Eventuality;
    readonly doctorId: string | null;
    readonly userId: string;
    readonly clinicalIndications: string | null;
    readonly items: readonly CreateTreatmentOrderItemDto[];
  },
): Promise<TreatmentApplicationOrder> {
  const year = getCaracasNow().year;
  const orderRepo = em.getRepository(TreatmentApplicationOrder);
  const orderNumber = await allocateSequentialCode(
    em,
    `NURSING_ORDER_${year}`,
    `ORD-TRT-${year}`,
    4,
    async (candidate) =>
      Boolean(await orderRepo.findOne({ where: { orderNumber: candidate }, select: ['id'] })),
  );

  const savedOrder = await orderRepo.save(
    orderRepo.create({
      orderNumber,
      eventualityId: params.eventuality.id,
      personId: params.eventuality.personId,
      contractPersonId: params.eventuality.contractPersonId,
      orderedByDoctorId: params.doctorId,
      orderedByUserId: params.userId,
      status: TreatmentApplicationOrderStatus.PENDING,
      clinicalIndications: params.clinicalIndications,
      totalInventoryCost: 0,
      totalCoverageCharged: 0,
    }),
  );

  const itemRepo = em.getRepository(TreatmentApplicationOrderItem);
  const itemEntities = params.items.map((item) =>
    itemRepo.create({
      orderId: savedOrder.id,
      treatmentItemId: item.treatmentItemId ?? null,
      inventoryVariantId: item.inventoryVariantId ?? null,
      medicationName: item.medicationName,
      dosage: item.dosage ?? null,
      administrationRoute: item.administrationRoute ?? null,
      quantityOrdered: item.quantityOrdered,
      quantityApplied: 0,
      instructions: item.instructions ?? null,
      isApplied: false,
    }),
  );
  await itemRepo.save(itemEntities);
  return savedOrder;
}

/**
 * Actualiza o cancela una orden aún PENDING durante la sincronización desde consulta médica.
 */
export async function updatePendingSyncedOrderInTx(
  em: EntityManager,
  pendingOrder: TreatmentApplicationOrder,
  nursingItems: readonly EventualityTreatmentItem[],
  clinicalIndications: string | null,
  doctorId: string | null,
): Promise<TreatmentApplicationOrder> {
  const orderRepo = em.getRepository(TreatmentApplicationOrder);
  const itemRepo = em.getRepository(TreatmentApplicationOrderItem);

  if (nursingItems.length === 0) {
    pendingOrder.status = TreatmentApplicationOrderStatus.CANCELLED;
    pendingOrder.cancelledAt = new Date();
    pendingOrder.cancellationReason =
      'Cancelada automáticamente al retirar los medicamentos de enfermería en consulta.';
    return orderRepo.save(pendingOrder);
  }

  pendingOrder.clinicalIndications = clinicalIndications;
  if (doctorId) pendingOrder.orderedByDoctorId = doctorId;
  await orderRepo.save(pendingOrder);

  await itemRepo.delete({ orderId: pendingOrder.id });
  const rows = nursingItems.map((item) =>
    itemRepo.create({
      orderId: pendingOrder.id,
      treatmentItemId: item.id,
      inventoryVariantId: item.inventoryVariantId ?? null,
      medicationName: item.medicationName,
      dosage: item.dosage ?? null,
      administrationRoute: item.administrationRoute ?? null,
      quantityOrdered: Number(item.quantityRequested ?? 1),
      quantityApplied: 0,
      instructions: item.instructions ?? null,
      isApplied: false,
    }),
  );
  await itemRepo.save(rows);
  return pendingOrder;
}

/**
 * Obtiene los `treatmentItemId` ya cubiertos por órdenes `IN_PROGRESS` o `APPLIED`
 * para evitar duplicarlos o alterar órdenes ya iniciadas al agregar tratamientos en interconsultas.
 */
export async function findCoveredNursingTreatmentItemIdsInTx(
  em: EntityManager,
  activeOrAppliedOrderIds: readonly string[],
): Promise<Set<string> | null> {
  if (activeOrAppliedOrderIds.length === 0) return new Set();
  const itemRepo = em.getRepository(TreatmentApplicationOrderItem);
  if (typeof itemRepo.find !== 'function') {
    return null;
  }
  const rows = await itemRepo.find({
    where: { orderId: In([...activeOrAppliedOrderIds]) },
    select: ['treatmentItemId'],
  });
  return new Set(rows.map((r) => r.treatmentItemId).filter((id): id is string => Boolean(id)));
}
