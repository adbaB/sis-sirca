import type { InventoryBatch } from '../entities/inventory-batch.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { classifyExpirationStatus, roundQuantity } from './inventory-domain.helper';

export type StockAlertLevel = 'OK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface InventoryKpiSummary {
  readonly totalProducts: number;
  readonly totalVariants: number;
  readonly medicationCount: number;
  readonly materialCount: number;
  readonly lowStockCount: number;
  readonly outOfStockCount: number;
  readonly expiringSoonBatchesCount: number;
  readonly expiredBatchesCount: number;
}

export interface SearchableBatchShape {
  readonly commercialBrand?: string | null;
  readonly manufacturer?: string | null;
}

export interface SearchableVariantShape {
  readonly sku: string;
  readonly alternativeCode?: string | null;
  readonly barcode?: string | null;
  readonly concentration?: string | null;
  readonly sizeOrGauge?: string | null;
  readonly currentStock: number;
  readonly minStock: number;
  readonly isActive: boolean;
  readonly batches?: readonly SearchableBatchShape[];
}

export interface SearchableProductShape {
  readonly code: string;
  readonly name: string;
  readonly activeIngredients?: readonly string[];
  readonly variants?: readonly SearchableVariantShape[];
}

export function getVariantStockAlert(currentStock: number, minStock: number): StockAlertLevel {
  const current = roundQuantity(Number(currentStock));
  const min = roundQuantity(Number(minStock));
  if (current <= 0) {
    return 'OUT_OF_STOCK';
  }
  if (min > 0 && current <= min) {
    return 'LOW_STOCK';
  }
  return 'OK';
}

export function normalizeSearchToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function matchesProductSearch(
  product: SearchableProductShape,
  rawSearch: string | undefined,
): boolean {
  const token = rawSearch ? normalizeSearchToken(rawSearch) : '';
  if (!token) return true;

  const productFields = [product.code, product.name, ...(product.activeIngredients ?? [])];
  if (productFields.some((f) => normalizeSearchToken(f).includes(token))) {
    return true;
  }

  for (const variant of product.variants ?? []) {
    const variantFields = [
      variant.sku,
      variant.alternativeCode ?? '',
      variant.barcode ?? '',
      variant.concentration ?? '',
      variant.sizeOrGauge ?? '',
    ];
    if (variantFields.some((f) => f && normalizeSearchToken(f).includes(token))) {
      return true;
    }

    for (const batch of variant.batches ?? []) {
      if (
        (batch.commercialBrand && normalizeSearchToken(batch.commercialBrand).includes(token)) ||
        (batch.manufacturer && normalizeSearchToken(batch.manufacturer).includes(token))
      ) {
        return true;
      }
    }
  }

  return false;
}

export function matchesProductStockFilter(
  product: SearchableProductShape,
  stockStatus: 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' | undefined,
): boolean {
  if (!stockStatus || stockStatus === 'ALL') return true;
  const activeVariants = (product.variants ?? []).filter((v) => v.isActive);
  return activeVariants.some(
    (v) => getVariantStockAlert(v.currentStock, v.minStock) === stockStatus,
  );
}

export function computeInventoryKpiSummary(
  variants: readonly InventoryProductVariant[],
  activeBatches: readonly InventoryBatch[],
): InventoryKpiSummary {
  const productIds = new Set<string>();
  const medicationIds = new Set<string>();
  const materialIds = new Set<string>();
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const v of variants) {
    if (v.product) {
      productIds.add(v.product.id);
      if (v.product.productType === InventoryProductType.MEDICAMENTO) {
        medicationIds.add(v.product.id);
      } else {
        materialIds.add(v.product.id);
      }
    }
    const alert = getVariantStockAlert(v.currentStock, v.minStock);
    if (alert === 'LOW_STOCK') lowStockCount += 1;
    if (alert === 'OUT_OF_STOCK') outOfStockCount += 1;
  }

  let expiringSoonBatchesCount = 0;
  let expiredBatchesCount = 0;
  for (const b of activeBatches) {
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
