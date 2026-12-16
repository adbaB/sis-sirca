import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { classifyExpirationStatus, roundQuantity } from './inventory-domain.helper';
import { getVariantStockAlert, type InventoryKpiSummary } from './inventory-search.helper';
import type { WarehouseCapabilityShape } from './inventory-warehouse.helper';

export interface WarehouseBatchStockShape {
  readonly variantId?: string;
  readonly warehouseId: string;
  readonly availableQuantity: number;
  readonly status: InventoryBatchStatus;
  readonly expirationDate?: Date | string | null;
}

export interface WarehouseStockSummary {
  readonly warehouseId: string;
  readonly warehouseCode: string;
  readonly warehouseName: string;
  readonly isDefault: boolean;
  readonly allowsDispatch: boolean;
  readonly allowsTreatmentApplication: boolean;
  readonly stock: number;
}

export interface KpiVariantShape {
  readonly id: string;
  readonly currentStock: number;
  readonly minStock: number;
  readonly isActive: boolean;
  readonly product?: { readonly id: string; readonly productType: InventoryProductType } | null;
  readonly batches?: readonly WarehouseBatchStockShape[];
}

/**
 * Suma el stock disponible en lotes ACTIVE de un almacén específico.
 */
export function computeVariantStockInWarehouse(
  batches: readonly WarehouseBatchStockShape[],
  warehouseId: string,
): number {
  let total = 0;
  for (const batch of batches) {
    if (batch.warehouseId === warehouseId && batch.status === InventoryBatchStatus.ACTIVE) {
      total += Number(batch.availableQuantity || 0);
    }
  }
  return roundQuantity(total);
}

/**
 * Suma el stock disponible en lotes ACTIVE pertenecientes a un conjunto permitido de almacenes.
 */
export function computeVariantStockForWarehouses(
  batches: readonly WarehouseBatchStockShape[],
  allowedWarehouseIds: ReadonlySet<string>,
): number {
  let total = 0;
  for (const batch of batches) {
    if (
      allowedWarehouseIds.has(batch.warehouseId) &&
      batch.status === InventoryBatchStatus.ACTIVE
    ) {
      total += Number(batch.availableQuantity || 0);
    }
  }
  return roundQuantity(total);
}

/**
 * Construye el desglose de existencias por cada almacén activo ordenado (default primero, luego nombre).
 */
export function computeWarehouseStockBreakdown(
  batches: readonly WarehouseBatchStockShape[],
  warehouses: readonly WarehouseCapabilityShape[],
): WarehouseStockSummary[] {
  const ordered = [...warehouses]
    .filter((w) => w.isActive)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));

  return ordered.map((wh) => ({
    warehouseId: wh.id,
    warehouseCode: wh.code,
    warehouseName: wh.name,
    isDefault: wh.isDefault,
    allowsDispatch: wh.allowsDispatch,
    allowsTreatmentApplication: wh.allowsTreatmentApplication,
    stock: computeVariantStockInWarehouse(batches, wh.id),
  }));
}

/**
 * Calcula los KPIs de inventario globales o filtrados por un `warehouseId`.
 */
export function filterAndComputeWarehouseKpis(
  variants: readonly KpiVariantShape[],
  batches: readonly WarehouseBatchStockShape[],
  warehouseId?: string,
): InventoryKpiSummary {
  const productIds = new Set<string>();
  const medicationIds = new Set<string>();
  const materialIds = new Set<string>();
  let lowStockCount = 0;
  let outOfStockCount = 0;

  const batchesByVariant = new Map<string, WarehouseBatchStockShape[]>();
  for (const b of batches) {
    if (!b.variantId) continue;
    const list = batchesByVariant.get(b.variantId) ?? [];
    list.push(b);
    batchesByVariant.set(b.variantId, list);
  }

  for (const v of variants) {
    if (v.product) {
      productIds.add(v.product.id);
      if (v.product.productType === InventoryProductType.MEDICAMENTO) {
        medicationIds.add(v.product.id);
      } else {
        materialIds.add(v.product.id);
      }
    }
    const variantBatches = v.batches ?? batchesByVariant.get(v.id) ?? [];
    const effectiveStock = warehouseId
      ? computeVariantStockInWarehouse(variantBatches, warehouseId)
      : roundQuantity(Number(v.currentStock));
    const alert = getVariantStockAlert(effectiveStock, v.minStock);
    if (alert === 'LOW_STOCK') lowStockCount += 1;
    if (alert === 'OUT_OF_STOCK') outOfStockCount += 1;
  }

  const scopedBatches = warehouseId
    ? batches.filter((b) => b.warehouseId === warehouseId)
    : batches;
  let expiringSoonBatchesCount = 0;
  let expiredBatchesCount = 0;
  for (const b of scopedBatches) {
    if (Number(b.availableQuantity) <= 0) continue;
    const exp = classifyExpirationStatus(b.expirationDate);
    if (exp === 'EXPIRING_SOON') expiringSoonBatchesCount += 1;
    if (exp === 'EXPIRED') expiredBatchesCount += 1;
  }

  return {
    totalProducts: productIds.size,
    totalVariants: variants.length,
    medicationCount: medicationIds.size,
    materialCount: materialIds.size,
    lowStockCount,
    outOfStockCount,
    expiringSoonBatchesCount,
    expiredBatchesCount,
  };
}
