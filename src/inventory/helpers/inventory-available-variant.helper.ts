import { normalizeDateOnly } from '../../common/utils/date.util';
import { QueryAvailableVariantsDto } from '../dto/query-inventory.dto';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  classifyExpirationStatus,
  type ExpirationClassification,
  roundQuantity,
} from './inventory-domain.helper';
import {
  getVariantStockAlert,
  normalizeSearchToken,
  type StockAlertLevel,
} from './inventory-search.helper';
import { computeVariantUsageMetrics } from './inventory-usage.helper';
import type { WarehouseCapabilityShape } from './inventory-warehouse.helper';
import {
  computeVariantStockForWarehouses,
  computeWarehouseStockBreakdown,
  type WarehouseStockSummary,
} from './inventory-warehouse-stock.helper';

export interface AvailableInventoryVariantDto {
  readonly id: string;
  readonly productId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly productType: InventoryProductType;
  readonly isCoveredByPolicy: boolean;
  readonly sku: string;
  readonly concentration: string | null;
  readonly sizeOrGauge: string | null;
  readonly presentation: string | null;
  readonly administrationRoute: string | null;
  readonly unitOfMeasure: string;
  readonly isMeasurable: boolean;
  readonly contentPerUnit: number | null;
  readonly usageUnit: string | null;
  readonly defaultUsageQuantity: number | null;
  readonly stockDeductionPerUse: number;
  readonly usesPerStockUnit: number | null;
  readonly estimatedRemainingUses: number | null;
  readonly currentStock: number;
  readonly minStock: number;
  readonly unitCost: number;
  readonly unitCostBs: number;
  readonly salePrice: number | null;
  readonly salePriceBs: number | null;
  readonly stockStatus: StockAlertLevel;
  readonly nearestExpirationDate: string | null;
  readonly expiringSoon: boolean;
  readonly hasExpiringSoonBatch: boolean;
  readonly expirationStatus: ExpirationClassification;
  readonly activeIngredients: string[];
  readonly warehouseStocks?: WarehouseStockSummary[];
}

export interface AvailableVariantScopeOptions {
  readonly allowedWarehouseIds?: ReadonlySet<string>;
  readonly warehouses?: readonly WarehouseCapabilityShape[];
}

function resolveScopedStock(
  v: InventoryProductVariant,
  allowedWarehouseIds?: ReadonlySet<string>,
): number {
  if (!allowedWarehouseIds) {
    return roundQuantity(Number(v.currentStock));
  }
  return computeVariantStockForWarehouses(v.batches ?? [], allowedWarehouseIds);
}

export function matchesAvailableVariantFilter(
  v: InventoryProductVariant,
  query: QueryAvailableVariantsDto,
  token: string,
  options?: AvailableVariantScopeOptions,
): boolean {
  if (!v.product || !v.product.isActive) return false;
  if (query.productType && v.product.productType !== query.productType) return false;
  const effectiveStock = resolveScopedStock(v, options?.allowedWarehouseIds);
  if (!query.includeOutOfStock && effectiveStock <= 0) return false;
  if (!token) return true;

  const fields = [
    v.product.name,
    v.product.code,
    ...(v.product.activeIngredients ?? []),
    v.sku,
    v.alternativeCode ?? '',
    v.barcode ?? '',
    v.concentration ?? '',
    v.sizeOrGauge ?? '',
  ];
  return fields.some((field) => field && normalizeSearchToken(field).includes(token));
}

export function mapToAvailableVariantDto(
  v: InventoryProductVariant,
  options?: AvailableVariantScopeOptions,
): AvailableInventoryVariantDto {
  const allowedIds = options?.allowedWarehouseIds;
  const activeBatches = (v.batches ?? [])
    .filter(
      (b) =>
        b.status === InventoryBatchStatus.ACTIVE &&
        Number(b.availableQuantity) > 0 &&
        (!allowedIds || allowedIds.has(b.warehouseId)),
    )
    .map((b) => ({
      date: normalizeDateOnly(b.expirationDate),
      status: classifyExpirationStatus(b.expirationDate),
    }));
  const dated = activeBatches
    .map((b) => b.date)
    .filter((d): d is string => Boolean(d))
    .sort();
  const nearestExpirationDate = dated[0] ?? null;
  const expirationStatus = classifyExpirationStatus(nearestExpirationDate);
  const hasExpiringSoonBatch = activeBatches.some((b) => b.status === 'EXPIRING_SOON');
  const currentStock = resolveScopedStock(v, allowedIds);
  const usageMetrics = computeVariantUsageMetrics({
    isMeasurable: v.isMeasurable,
    contentPerUnit: v.contentPerUnit,
    usageUnit: v.usageUnit,
    defaultUsageQuantity: v.defaultUsageQuantity,
    currentStock,
  });

  const scopedWarehouses = options?.warehouses
    ? allowedIds
      ? options.warehouses.filter((w) => allowedIds.has(w.id))
      : options.warehouses
    : undefined;

  return {
    id: v.id,
    productId: v.productId,
    productCode: v.product?.code ?? '',
    productName: v.product?.name ?? v.sku,
    productType: v.product?.productType ?? InventoryProductType.MEDICAMENTO,
    isCoveredByPolicy: v.product?.isCoveredByPolicy ?? true,
    sku: v.sku,
    concentration: v.concentration ?? null,
    sizeOrGauge: v.sizeOrGauge ?? null,
    presentation: v.presentation ?? null,
    administrationRoute: v.administrationRoute ?? null,
    unitOfMeasure: v.unitOfMeasure,
    isMeasurable: usageMetrics.isMeasurable,
    contentPerUnit:
      v.contentPerUnit !== null && v.contentPerUnit !== undefined ? Number(v.contentPerUnit) : null,
    usageUnit: v.usageUnit ?? null,
    defaultUsageQuantity:
      v.defaultUsageQuantity !== null && v.defaultUsageQuantity !== undefined
        ? Number(v.defaultUsageQuantity)
        : null,
    stockDeductionPerUse: usageMetrics.stockDeductionPerUse,
    usesPerStockUnit: usageMetrics.usesPerStockUnit,
    estimatedRemainingUses: usageMetrics.estimatedRemainingUses,
    currentStock,
    minStock: roundQuantity(Number(v.minStock)),
    unitCost: Number(v.unitCost),
    unitCostBs: Number(v.unitCostBs ?? 0),
    salePrice: v.salePrice !== null && v.salePrice !== undefined ? Number(v.salePrice) : null,
    salePriceBs:
      v.salePriceBs !== null && v.salePriceBs !== undefined ? Number(v.salePriceBs) : null,
    stockStatus: getVariantStockAlert(currentStock, v.minStock),
    nearestExpirationDate,
    expiringSoon: expirationStatus === 'EXPIRING_SOON' || hasExpiringSoonBatch,
    hasExpiringSoonBatch,
    expirationStatus,
    activeIngredients: v.product?.activeIngredients ?? [],
    ...(scopedWarehouses
      ? { warehouseStocks: computeWarehouseStockBreakdown(v.batches ?? [], scopedWarehouses) }
      : {}),
  };
}
