import { EntityManager } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import {
  InventoryBatch,
  InventoryBatchStatus,
} from '../../inventory/entities/inventory-batch.entity';
import {
  InventoryMovement,
  InventoryMovementType,
} from '../../inventory/entities/inventory-movement.entity';
import {
  InventoryProduct,
  InventoryProductType,
} from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { computeTotalCostBs } from '../../inventory/helpers/inventory-bolivares.helper';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import {
  computeVariantWarehouseStockInTx,
  resolveWarehouseInTx,
} from '../../inventory/helpers/inventory-warehouse-tx.helper';
import {
  type StaffDispensationMetadataInput,
  validateStaffDispensationMetadata,
} from '../../inventory/helpers/staff-dispensation.helper';
import type { DeductStockFefoResult } from '../../inventory/services/inventory-stock.service';
import type { StaffDispensationService } from '../../inventory/services/staff-dispensation.service';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import {
  buildInventoryDetailDisplayName,
  computeProportionalReturnAmounts,
  type ProportionalReturnResult,
  resolveInventoryChargePricing,
} from './eventuality-inventory.helper';

export interface RestoreInventoryReturnStockParams {
  readonly variant: InventoryProductVariant;
  readonly batchId: string | null;
  readonly warehouseId?: string | null;
  readonly quantity: number;
  readonly unitCost: number;
  readonly eventualityId: string;
  readonly reason: string;
  readonly userId?: string;
}

/**
 * Restaura el stock en el lote original (reactivando lotes DEPLETED) y en la variante,
 * registrando el movimiento auditable `ENTRY_RETURN` en el Kardex dentro de la transacción activa.
 */
export async function restoreBatchAndVariantStockInTx(
  em: EntityManager,
  params: RestoreInventoryReturnStockParams,
): Promise<InventoryMovement> {
  const qty = roundQuantity(params.quantity);
  let resolvedWarehouseId = params.warehouseId ?? undefined;
  let restoredBatch: InventoryBatch | null = null;
  if (params.batchId) {
    const batchRepo = em.getRepository(InventoryBatch);
    restoredBatch = await batchRepo.findOne({
      where: { id: params.batchId },
      lock: { mode: 'pessimistic_write' },
    });
    if (restoredBatch?.warehouseId) {
      resolvedWarehouseId = restoredBatch.warehouseId;
    }
  }
  if (!resolvedWarehouseId) {
    const fallbackWarehouse = await resolveWarehouseInTx(em);
    resolvedWarehouseId = fallbackWarehouse.id;
  }

  const whStockBefore = await computeVariantWarehouseStockInTx(
    em,
    params.variant.id,
    resolvedWarehouseId,
  );
  if (restoredBatch) {
    restoredBatch.availableQuantity = roundQuantity(Number(restoredBatch.availableQuantity) + qty);
    if (restoredBatch.status === InventoryBatchStatus.DEPLETED) {
      restoredBatch.status = InventoryBatchStatus.ACTIVE;
    }
    await em.getRepository(InventoryBatch).save(restoredBatch);
  }

  const stockBefore = roundQuantity(Number(params.variant.currentStock));
  const stockAfter = roundQuantity(stockBefore + qty);
  params.variant.currentStock = stockAfter;
  await em.getRepository(InventoryProductVariant).save(params.variant);

  const whStockAfter = roundQuantity(whStockBefore + qty);
  const unitCostBs = roundMoney(
    Number(restoredBatch?.unitCostBs ?? params.variant.unitCostBs ?? 0),
  );
  const movementRepo = em.getRepository(InventoryMovement);
  return movementRepo.save(
    movementRepo.create({
      variantId: params.variant.id,
      batchId: params.batchId,
      warehouseId: resolvedWarehouseId,
      movementType: InventoryMovementType.ENTRY_RETURN,
      quantity: qty,
      stockBefore: whStockBefore,
      stockAfter: whStockAfter,
      unitCost: roundMoney(params.unitCost),
      unitCostBs,
      totalCostBs: computeTotalCostBs(qty, unitCostBs),
      exchangeRate: restoredBatch?.exchangeRate ?? null,
      eventualityId: params.eventualityId,
      performedByUserId: params.userId ?? null,
      reasonOrNotes: params.reason,
    }),
  );
}

/**
 * Crea renglones `SIRCA_INVENTORY` en `eventuality_extraction_details` a partir de la deducción FEFO.
 */
export async function createDispatchedExtractionDetailsInTx(
  em: EntityManager,
  eventualityId: string,
  deduction: DeductStockFefoResult,
  factor: number,
): Promise<{
  details: EventualityExtractionDetail[];
  addedCost: number;
  coveredAdded: number;
}> {
  const product = await em.getRepository(InventoryProduct).findOne({
    where: { id: deduction.variant.productId },
  });
  const category =
    product?.productType === InventoryProductType.MATERIAL_MEDICO
      ? ConsumptionCategory.MATERIAL
      : ConsumptionCategory.MEDICAMENTO;
  const itemName = buildInventoryDetailDisplayName(product?.name, deduction.variant);
  const isCovered = product?.isCoveredByPolicy ?? true;
  const detailRepo = em.getRepository(EventualityExtractionDetail);

  const details: EventualityExtractionDetail[] = [];
  let addedCost = 0;
  let coveredAdded = 0;

  for (const movement of deduction.movements) {
    const qty = roundQuantity(Number(movement.quantity));
    const pricing = resolveInventoryChargePricing({
      unitCost: Number(movement.unitCost),
      variantSalePrice: deduction.variant.salePrice,
      appliedFactor: factor,
      isCoveredByPolicy: isCovered,
      quantity: qty,
    });
    const created = detailRepo.create({
      eventualityId,
      category,
      itemName,
      quantity: qty,
      unitCost: pricing.unitCost,
      totalCost: pricing.totalCost,
      calculatedSalePrice: pricing.calculatedSalePrice,
      status: ExtractionStatus.ADDED,
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      inventoryVariantId: deduction.variant.id,
      inventoryMovementId: movement.id,
      returnedQuantity: 0,
    });
    details.push(await detailRepo.save(created));
    addedCost = roundMoney(addedCost + pricing.totalCost);
    coveredAdded = roundMoney(coveredAdded + pricing.coveredCharge);
  }

  return { details, addedCost, coveredAdded };
}

/**
 * Ejecuta la devolución física al inventario y actualiza el renglón `SIRCA_INVENTORY`.
 */
export async function applyReturnInventoryUpdatesInTx(
  em: EntityManager,
  detail: EventualityExtractionDetail,
  quantity: number,
  reason: string,
  userId?: string,
): Promise<{
  updatedDetail: EventualityExtractionDetail;
  returnMovement: InventoryMovement;
  plan: ProportionalReturnResult;
}> {
  const origMovement = await em.getRepository(InventoryMovement).findOne({
    where: { id: detail.inventoryMovementId! },
  });
  const variant = await em.getRepository(InventoryProductVariant).findOne({
    where: { id: detail.inventoryVariantId! },
    lock: { mode: 'pessimistic_write' },
  });
  if (!variant) {
    throw new EntityNotFoundException('InventoryProductVariant', detail.inventoryVariantId!);
  }
  const product = await em.getRepository(InventoryProduct).findOne({
    where: { id: variant.productId },
  });

  const plan = computeProportionalReturnAmounts({
    detailQuantity: Number(detail.quantity),
    alreadyReturned: Number(detail.returnedQuantity || 0),
    returnQuantity: quantity,
    totalCost: Number(detail.totalCost),
    calculatedSalePrice: Number(detail.calculatedSalePrice),
    isCoveredByPolicy: product?.isCoveredByPolicy ?? true,
  });

  const returnMovement = await restoreBatchAndVariantStockInTx(em, {
    variant,
    batchId: origMovement?.batchId ?? null,
    warehouseId: origMovement?.warehouseId ?? null,
    quantity,
    unitCost: Number(origMovement?.unitCost ?? detail.unitCost ?? 0),
    eventualityId: detail.eventualityId,
    reason,
    userId,
  });

  detail.returnedQuantity = plan.nextReturnedQuantity;
  detail.returnMovementId = returnMovement.id;
  detail.returnedAt = new Date();
  detail.returnedByUserId = userId ?? null;
  detail.returnReason = reason;
  if (plan.isFullReturn) {
    detail.status = ExtractionStatus.REMOVED;
  } else {
    detail.totalCost = plan.nextTotalCost;
    detail.calculatedSalePrice = plan.nextCalculatedSalePrice;
  }
  const updatedDetail = await em.getRepository(EventualityExtractionDetail).save(detail);

  return { updatedDetail, returnMovement, plan };
}

/**
 * Valida si la eventualidad pertenece a un contrato de personal interno SIRCA
 * y exige metadatos + usuario autenticado antes de descontar inventario.
 */
export async function resolveAndValidateStaffDispatchTargetInTx(
  em: EntityManager,
  staffDispensationService: StaffDispensationService | undefined,
  eventualityId: string,
  metadata: StaffDispensationMetadataInput | undefined,
  userId?: string,
) {
  if (!staffDispensationService) return null;
  const staffTarget = await staffDispensationService.resolveTargetIfInternalStaff(em, {
    eventualityId,
  });
  if (!staffTarget) return null;
  validateStaffDispensationMetadata(metadata);
  if (!userId) {
    throw new InvalidDomainOperationException(
      'Se requiere usuario autenticado para registrar dispensación al personal interno SIRCA.',
    );
  }
  return staffTarget;
}
