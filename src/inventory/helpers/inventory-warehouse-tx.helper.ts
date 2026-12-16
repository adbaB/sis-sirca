import { EntityManager } from 'typeorm';
import { EntityNotFoundException, InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { InventoryWarehouse } from '../entities/inventory-warehouse.entity';
import { roundQuantity } from './inventory-domain.helper';
import {
  assertWarehouseAllowsCapability,
  type WarehouseCapability,
} from './inventory-warehouse.helper';
import { loadTargetBatchesForExit, lockVariantOrThrow } from './inventory-stock-tx.helper';

/**
 * Resuelve un almacén activo por ID explícito o mediante el almacén por defecto (`isDefault = true`).
 */
export async function resolveWarehouseInTx(
  em: EntityManager,
  warehouseId?: string,
): Promise<InventoryWarehouse> {
  const repo = em.getRepository(InventoryWarehouse);
  if (warehouseId) {
    const found = await repo.findOne({ where: { id: warehouseId } });
    if (!found) {
      throw new EntityNotFoundException('InventoryWarehouse', warehouseId);
    }
    if (!found.isActive) {
      throw new InvalidDomainOperationException(
        `El almacén "${found.name}" está inactivo y no admite operaciones.`,
      );
    }
    return found;
  }

  const defaultWarehouse = await repo.findOne({
    where: { isDefault: true, isActive: true },
  });
  if (!defaultWarehouse) {
    throw new InvalidDomainOperationException(
      'No existe un almacén principal activo configurado por defecto en el sistema.',
    );
  }
  return defaultWarehouse;
}

/**
 * Resuelve y valida un almacén habilitado para una capacidad operativa (`DISPATCH` o `TREATMENT_APPLICATION`).
 * Si `warehouseId` se omite, auto-selecciona únicamente cuando existe exactamente 1 almacén activo capaz.
 */
export async function resolveCapableWarehouseInTx(
  em: EntityManager,
  capability: WarehouseCapability,
  warehouseId?: string,
): Promise<InventoryWarehouse> {
  const repo = em.getRepository(InventoryWarehouse);
  if (warehouseId) {
    const found = await repo.findOne({ where: { id: warehouseId } });
    if (!found) {
      throw new EntityNotFoundException('InventoryWarehouse', warehouseId);
    }
    assertWarehouseAllowsCapability(found, capability);
    return found;
  }

  const where =
    capability === 'DISPATCH'
      ? { isActive: true, allowsDispatch: true }
      : { isActive: true, allowsTreatmentApplication: true };
  const candidates = await repo.find({
    where,
    order: { isDefault: 'DESC', name: 'ASC' },
  });

  const label = capability === 'DISPATCH' ? 'despacho' : 'aplicación de tratamientos';
  if (candidates.length === 0) {
    throw new InvalidDomainOperationException(
      `No existe ningún almacén activo habilitado para ${label}. Configure uno en Inventario > Almacenes.`,
    );
  }
  if (candidates.length > 1) {
    throw new InvalidDomainOperationException(
      `Existen múltiples almacenes habilitados para ${label}; debe indicar explícitamente el almacén origen.`,
    );
  }
  return candidates[0];
}

/**
 * Calcula el stock disponible actual de una variante dentro de un almacén específico
 * sumando los lotes ACTIVE de dicho almacén en la transacción en curso.
 */
export async function computeVariantWarehouseStockInTx(
  em: EntityManager,
  variantId: string,
  warehouseId: string,
): Promise<number> {
  const batches = await em.getRepository(InventoryBatch).find({
    where: { variantId, warehouseId, status: InventoryBatchStatus.ACTIVE },
    select: ['id', 'availableQuantity'],
  });
  const total = batches.reduce((acc, b) => acc + Number(b.availableQuantity || 0), 0);
  return roundQuantity(total);
}

/**
 * Resuelve el almacén efectivo y carga los lotes bloqueados para una deducción FEFO.
 */
export async function resolveDeductionWarehouseAndBatchesInTx(
  em: EntityManager,
  variantId: string,
  warehouseId?: string,
  batchId?: string,
): Promise<{
  readonly warehouseId: string;
  readonly warehouseStockBefore: number;
  readonly batches: InventoryBatch[];
}> {
  let effectiveWarehouseId = warehouseId;
  if (effectiveWarehouseId) {
    await resolveWarehouseInTx(em, effectiveWarehouseId);
  } else if (batchId) {
    const targetBatch = await em.getRepository(InventoryBatch).findOne({
      where: { id: batchId, variantId },
      select: ['id', 'warehouseId'],
    });
    if (!targetBatch) {
      throw new EntityNotFoundException('InventoryBatch', batchId);
    }
    effectiveWarehouseId = targetBatch.warehouseId;
  } else {
    const defaultWh = await resolveWarehouseInTx(em);
    effectiveWarehouseId = defaultWh.id;
  }

  const batches = await loadTargetBatchesForExit(
    em.getRepository(InventoryBatch),
    variantId,
    batchId,
    effectiveWarehouseId,
  );
  const warehouseStockBefore = await computeVariantWarehouseStockInTx(
    em,
    variantId,
    effectiveWarehouseId,
  );
  return { warehouseId: effectiveWarehouseId, warehouseStockBefore, batches };
}

/**
 * Bloquea la variante y el lote específico junto al stock actual de ese lote en su almacén.
 */
export async function lockBatchWithVariantInTx(
  em: EntityManager,
  batchId: string,
): Promise<{
  readonly variant: InventoryProductVariant;
  readonly batch: InventoryBatch;
  readonly warehouseStockBefore: number;
}> {
  const batchRepo = em.getRepository(InventoryBatch);
  const meta = await batchRepo.findOne({ where: { id: batchId }, select: ['id', 'variantId'] });
  if (!meta) throw new EntityNotFoundException('InventoryBatch', batchId);

  const variant = await lockVariantOrThrow(em, meta.variantId);
  const batch = await batchRepo.findOne({
    where: { id: batchId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!batch) throw new EntityNotFoundException('InventoryBatch', batchId);

  const warehouseStockBefore = await computeVariantWarehouseStockInTx(
    em,
    variant.id,
    batch.warehouseId,
  );
  return { variant, batch, warehouseStockBefore };
}
