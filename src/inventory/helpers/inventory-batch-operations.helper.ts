import { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { RegisterBatchEntryDto } from '../dto/inventory-stock.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import type { BoxConversionResult } from './inventory-conversion.helper';
import { computeTotalCostBs, type ResolvedBolivaresCost } from './inventory-bolivares.helper';
import { roundMoney, roundQuantity } from './inventory-domain.helper';
import { buildBatchCreationPayload } from './inventory-payload.helper';

export interface BatchQuantityEditPlan {
  readonly changed: boolean;
  readonly oldQty: number;
  readonly targetQty: number;
  readonly delta: number;
  readonly absDelta: number;
  readonly newVariantStock: number;
  readonly newInitialQuantity: number;
  readonly newStatus: InventoryBatchStatus;
  readonly movementType: InventoryMovementType;
}

/**
 * Busca en la transacción un lote existente de la misma variante por número de lote
 * (insensible a mayúsculas y espacios) bajo bloqueo pesimista.
 */
export async function findMatchingBatchInTx(
  em: EntityManager,
  variantId: string,
  batchNumber: string,
  warehouseId?: string,
): Promise<InventoryBatch | null> {
  const normalized = batchNumber.trim();
  if (!normalized) return null;

  const batchRepo = em.getRepository(InventoryBatch);
  if (typeof batchRepo.createQueryBuilder !== 'function') {
    return null;
  }

  const qb = batchRepo
    .createQueryBuilder('b')
    .setLock('pessimistic_write')
    .where('b.variantId = :variantId', { variantId })
    .andWhere('UPPER(TRIM(b.batchNumber)) = UPPER(:batchNumber)', { batchNumber: normalized });
  if (warehouseId) {
    qb.andWhere('b.warehouseId = :warehouseId', { warehouseId });
  }
  return qb.getOne();
}

/**
 * Suma el ingreso al lote existente de la misma variante y reactiva el lote si estaba DEPLETED.
 */
export function applyBatchReloadMutation(
  existing: InventoryBatch,
  dto: RegisterBatchEntryDto,
  conversion: BoxConversionResult,
  bolivaresCost?: ResolvedBolivaresCost,
): InventoryBatch {
  if (existing.status === InventoryBatchStatus.EXPIRED) {
    throw new InvalidDomainOperationException(
      `El lote "${existing.batchNumber}" está vencido (EXPIRED) y no permite recargar stock. Registre un nuevo número de lote.`,
    );
  }

  existing.initialQuantity = roundQuantity(
    Number(existing.initialQuantity) + conversion.totalUnits,
  );
  existing.availableQuantity = roundQuantity(
    Number(existing.availableQuantity) + conversion.totalUnits,
  );

  if (existing.status === InventoryBatchStatus.DEPLETED && existing.availableQuantity > 0) {
    existing.status = InventoryBatchStatus.ACTIVE;
  }

  if (dto.commercialBrand) existing.commercialBrand = dto.commercialBrand;
  if (dto.manufacturer) existing.manufacturer = dto.manufacturer;
  if (dto.supplierName) existing.supplierName = dto.supplierName;
  if (dto.invoiceReference) existing.invoiceReference = dto.invoiceReference;
  if (!existing.expirationDate && dto.expirationDate) {
    existing.expirationDate = dto.expirationDate;
  }
  if (conversion.unitCost > 0) {
    existing.unitCost = conversion.unitCost;
  }
  if (bolivaresCost && bolivaresCost.unitCostBs > 0) {
    existing.unitCostBs = bolivaresCost.unitCostBs;
  }
  if (bolivaresCost?.exchangeRate) {
    existing.exchangeRate = bolivaresCost.exchangeRate;
  }

  return existing;
}

/**
 * Calcula el plan de ajuste directo de cantidad disponible de un lote específico.
 */
export function computeBatchQuantityEditPlan(
  batch: Pick<InventoryBatch, 'batchNumber' | 'status' | 'availableQuantity' | 'initialQuantity'>,
  variantCurrentStock: number,
  newAvailableQuantity: number,
): BatchQuantityEditPlan {
  const targetQty = roundQuantity(Number(newAvailableQuantity));
  if (targetQty < 0) {
    throw new InvalidDomainOperationException('La cantidad del lote no puede ser negativa.');
  }

  if (batch.status === InventoryBatchStatus.EXPIRED && targetQty > 0) {
    throw new InvalidDomainOperationException(
      `El lote "${batch.batchNumber}" está vencido (EXPIRED) y no puede recibir cantidad positiva.`,
    );
  }

  const oldQty = roundQuantity(Number(batch.availableQuantity));
  const delta = roundQuantity(targetQty - oldQty);
  if (delta === 0) {
    return {
      changed: false,
      oldQty,
      targetQty,
      delta: 0,
      absDelta: 0,
      newVariantStock: roundQuantity(Number(variantCurrentStock)),
      newInitialQuantity: roundQuantity(Number(batch.initialQuantity)),
      newStatus: batch.status,
      movementType: InventoryMovementType.ENTRY_ADJUSTMENT,
    };
  }

  const newVariantStock = roundQuantity(Number(variantCurrentStock) + delta);
  if (newVariantStock < 0) {
    throw new InvalidDomainOperationException(
      `La reducción de lote (${delta}) dejaría negativo el stock total de la variante.`,
    );
  }

  const currentInitial = roundQuantity(Number(batch.initialQuantity));
  const newInitialQuantity = targetQty > currentInitial ? targetQty : currentInitial;

  let newStatus = batch.status;
  if (targetQty === 0 && batch.status !== InventoryBatchStatus.EXPIRED) {
    newStatus = InventoryBatchStatus.DEPLETED;
  } else if (batch.status === InventoryBatchStatus.DEPLETED && targetQty > 0) {
    newStatus = InventoryBatchStatus.ACTIVE;
  }

  const movementType =
    delta > 0 ? InventoryMovementType.ENTRY_ADJUSTMENT : InventoryMovementType.EXIT_ADJUSTMENT;

  return {
    changed: true,
    oldQty,
    targetQty,
    delta,
    absDelta: roundQuantity(Math.abs(delta)),
    newVariantStock,
    newInitialQuantity,
    newStatus,
    movementType,
  };
}

/**
 * Construye el payload de movimiento Kardex para edición directa de cantidad de un lote.
 */
export function buildBatchQuantityEditMovementPayload(params: {
  readonly variantId: string;
  readonly batchId: string;
  readonly warehouseId: string;
  readonly batchNumber: string;
  readonly unitCost: number;
  readonly unitCostBs?: number;
  readonly exchangeRate?: number | null;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly plan: BatchQuantityEditPlan;
  readonly reason: string;
  readonly userId?: string;
}) {
  const unitCostBs = roundMoney(Number(params.unitCostBs ?? 0));
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    warehouseId: params.warehouseId,
    movementType: params.plan.movementType,
    quantity: params.plan.absDelta,
    stockBefore: params.stockBefore,
    stockAfter: params.stockAfter,
    unitCost: Number(params.unitCost),
    unitCostBs,
    totalCostBs: computeTotalCostBs(params.plan.absDelta, unitCostBs),
    exchangeRate: params.exchangeRate ?? null,
    performedByUserId: params.userId ?? null,
    reasonOrNotes: `Edición directa lote #${params.batchNumber} (${params.plan.oldQty} -> ${params.plan.targetQty}): ${params.reason}`,
  };
}

/**
 * Crea o recarga el lote ingresado en el almacén y actualiza stock y costos vigentes de la variante.
 */
export async function upsertEnteredBatchAndVariantInTx(
  em: EntityManager,
  variant: InventoryProductVariant,
  warehouseId: string,
  dto: RegisterBatchEntryDto,
  conversion: BoxConversionResult,
  bolivaresCost: ResolvedBolivaresCost,
): Promise<{ savedBatch: InventoryBatch; isReload: boolean }> {
  const batchRepo = em.getRepository(InventoryBatch);
  const existingBatch = await findMatchingBatchInTx(em, variant.id, dto.batchNumber, warehouseId);
  const savedBatch = existingBatch
    ? await batchRepo.save(applyBatchReloadMutation(existingBatch, dto, conversion, bolivaresCost))
    : await batchRepo.save(
        batchRepo.create(
          buildBatchCreationPayload(variant.id, dto, conversion, warehouseId, bolivaresCost),
        ),
      );

  variant.currentStock = roundQuantity(Number(variant.currentStock) + conversion.totalUnits);
  if (bolivaresCost.unitCostUsd > 0) variant.unitCost = bolivaresCost.unitCostUsd;
  if (bolivaresCost.unitCostBs > 0) variant.unitCostBs = bolivaresCost.unitCostBs;
  await em.getRepository(InventoryProductVariant).save(variant);

  return { savedBatch, isReload: Boolean(existingBatch) };
}
