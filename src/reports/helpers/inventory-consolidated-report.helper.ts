import { formatDateES, normalizeDateOnly } from '../../common/utils/date.util';
import { InventoryBatchStatus } from '../../inventory/entities/inventory-batch.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import {
  BatchAlertLevel,
  BatchAlertRow,
  ConsolidatedBatchInput,
  ConsolidatedStockAndAlertsResult,
  ConsolidatedStockRow,
  ConsolidatedVariantInput,
  InventoryAlertFilter,
  StockAlertLevel,
  StockAlertRow,
} from '../interfaces/inventory-consolidated-report.interface';
import { buildKardexReportRows, MOVEMENT_TYPE_META } from './inventory-consolidated-kardex.helper';

export type * from '../interfaces/inventory-consolidated-report.interface';
export { buildKardexReportRows, MOVEMENT_TYPE_META };

const BATCH_ALERT_PRIORITY: Record<BatchAlertRow['alertLevel'], number> = {
  EXPIRED: 0,
  QUARANTINE: 1,
  EXPIRING_SOON: 2,
};

const BATCH_ALERT_LABEL: Record<BatchAlertRow['alertLevel'], string> = {
  EXPIRED: 'Vencido',
  QUARANTINE: 'En Cuarentena',
  EXPIRING_SOON: 'Por Vencer',
};

const STOCK_ALERT_LABEL: Record<StockAlertLevel, string> = {
  OUT_OF_STOCK: 'Agotado',
  LOW_STOCK: 'Stock Bajo',
  OK: 'Normal',
};

const roundMoney = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
const roundQty = (v: number): number => Math.round((v + Number.EPSILON) * 1000) / 1000;

export function classifyStockAlert(currentStock: number, minStock: number): StockAlertLevel {
  if (currentStock <= 0) return 'OUT_OF_STOCK';
  if (currentStock <= minStock) return 'LOW_STOCK';
  return 'OK';
}

export function classifyBatchAlert(
  batch: { readonly status: InventoryBatchStatus; readonly expirationDate?: Date | string | null },
  todayIso: string,
  expirationWindowDays = 30,
): { readonly level: BatchAlertLevel; readonly daysToExpire: number | null } {
  const expIso = normalizeDateOnly(batch.expirationDate);
  const daysToExpire = expIso
    ? Math.round(
        (Date.parse(`${expIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000,
      )
    : null;

  if (
    batch.status === InventoryBatchStatus.EXPIRED ||
    (daysToExpire !== null && daysToExpire < 0)
  ) {
    return { level: 'EXPIRED', daysToExpire };
  }
  if (batch.status === InventoryBatchStatus.QUARANTINE) {
    return { level: 'QUARANTINE', daysToExpire };
  }
  if (daysToExpire === null) return { level: 'NO_EXPIRY', daysToExpire: null };
  if (batch.status === InventoryBatchStatus.ACTIVE && daysToExpire <= expirationWindowDays) {
    return { level: 'EXPIRING_SOON', daysToExpire };
  }
  return { level: 'VALID', daysToExpire };
}

function groupBatchesByVariant(
  batches: readonly ConsolidatedBatchInput[],
): Map<string, ConsolidatedBatchInput[]> {
  const map = new Map<string, ConsolidatedBatchInput[]>();
  for (const b of batches) {
    const list = map.get(b.variantId) ?? [];
    list.push(b);
    map.set(b.variantId, list);
  }
  return map;
}

function filterAlertsByOption(
  allStockRows: readonly ConsolidatedStockRow[],
  allStockAlerts: readonly StockAlertRow[],
  allBatchAlerts: readonly BatchAlertRow[],
  filter: InventoryAlertFilter,
) {
  const stockAlerts =
    filter === 'LOW_STOCK' || filter === 'OUT_OF_STOCK'
      ? allStockAlerts.filter((a) => a.severity === filter)
      : filter === 'EXPIRING_SOON' || filter === 'EXPIRED'
        ? []
        : allStockAlerts;

  const batchAlerts =
    filter === 'EXPIRING_SOON' || filter === 'EXPIRED'
      ? allBatchAlerts.filter((b) => b.alertLevel === filter)
      : filter === 'LOW_STOCK' || filter === 'OUT_OF_STOCK'
        ? []
        : allBatchAlerts;

  const alertIds = new Set([
    ...stockAlerts.map((a) => a.variantId),
    ...batchAlerts.map((b) => b.variantId),
  ]);
  const stockRows =
    filter === 'ALL' ? allStockRows : allStockRows.filter((r) => alertIds.has(r.variantId));
  return { stockRows, stockAlerts, batchAlerts };
}

export function buildConsolidatedStockAndAlerts(
  variants: readonly ConsolidatedVariantInput[],
  batches: readonly ConsolidatedBatchInput[],
  todayIso: string,
  options?: { readonly alertFilter?: InventoryAlertFilter; readonly expirationWindowDays?: number },
): ConsolidatedStockAndAlertsResult {
  const windowDays = options?.expirationWindowDays ?? 30;
  const batchesByVariant = groupBatchesByVariant(batches);
  const allStockRows: ConsolidatedStockRow[] = [];
  const allStockAlerts: StockAlertRow[] = [];
  const allBatchAlerts: BatchAlertRow[] = [];
  let unfilteredTotalValuationUsd = 0;

  for (const v of variants) {
    const stockAlert = classifyStockAlert(v.currentStock, v.minStock);
    const valuationUsd = roundMoney(v.currentStock * v.unitCost);
    unfilteredTotalValuationUsd = roundMoney(unfilteredTotalValuationUsd + valuationUsd);

    const vBatches = (batchesByVariant.get(v.id) ?? []).filter(
      (b) =>
        b.availableQuantity > 0 ||
        b.status === InventoryBatchStatus.EXPIRED ||
        b.status === InventoryBatchStatus.QUARANTINE,
    );
    const nextExpiry = vBatches
      .filter((b) => b.expirationDate)
      .map((b) => formatDateES(b.expirationDate!, 'dd/MM/yyyy'))
      .sort()[0];

    allStockRows.push({
      variantId: v.id,
      productCode: v.productCode,
      productName: v.productName,
      productTypeLabel:
        v.productType === InventoryProductType.MEDICAMENTO ? 'Medicamento' : 'Material Médico',
      categoryName: v.categoryName,
      sku: v.sku,
      presentationLabel: v.presentationLabel,
      unitOfMeasure: v.unitOfMeasure,
      storageLocation: v.storageLocation,
      currentStock: roundQty(v.currentStock),
      minStock: roundQty(v.minStock),
      unitCost: roundMoney(v.unitCost),
      valuationUsd,
      stockAlert,
      stockAlertLabel: STOCK_ALERT_LABEL[stockAlert],
      activeBatchesSummary:
        vBatches.length > 0
          ? `${vBatches.length} lote(s)${nextExpiry ? ` · Próx: ${nextExpiry}` : ''}`
          : 'Sin lotes activos',
    });

    if (stockAlert !== 'OK') {
      allStockAlerts.push({
        variantId: v.id,
        sku: v.sku,
        productName: v.productName,
        categoryName: v.categoryName,
        currentStock: roundQty(v.currentStock),
        minStock: roundQty(v.minStock),
        deficit: Math.max(0, roundQty(v.minStock - v.currentStock)),
        severity: stockAlert,
        severityLabel: STOCK_ALERT_LABEL[stockAlert],
      });
    }

    for (const batch of vBatches) {
      const classified = classifyBatchAlert(batch, todayIso, windowDays);
      if (
        classified.level === 'EXPIRED' ||
        classified.level === 'QUARANTINE' ||
        classified.level === 'EXPIRING_SOON'
      ) {
        allBatchAlerts.push({
          batchId: batch.id,
          variantId: v.id,
          warehouseName: batch.warehouseName || '-',
          sku: v.sku,
          productName: v.productName,
          batchNumber: batch.batchNumber,
          commercialBrand: batch.commercialBrand || 'N/A',
          expirationDateFormatted: batch.expirationDate
            ? formatDateES(batch.expirationDate, 'dd/MM/yyyy')
            : 'Sin fecha',
          daysToExpire: classified.daysToExpire,
          availableQuantity: roundQty(batch.availableQuantity),
          alertLevel: classified.level,
          alertLabel: BATCH_ALERT_LABEL[classified.level],
        });
      }
    }
  }

  allStockAlerts.sort((a, b) =>
    a.severity === b.severity ? b.deficit - a.deficit : a.severity === 'OUT_OF_STOCK' ? -1 : 1,
  );
  allBatchAlerts.sort(
    (a, b) =>
      BATCH_ALERT_PRIORITY[a.alertLevel] - BATCH_ALERT_PRIORITY[b.alertLevel] ||
      (a.daysToExpire ?? 9999) - (b.daysToExpire ?? 9999),
  );

  const filtered = filterAlertsByOption(
    allStockRows,
    allStockAlerts,
    allBatchAlerts,
    options?.alertFilter ?? 'ALL',
  );
  return {
    ...filtered,
    summary: {
      totalVariants: filtered.stockRows.length,
      totalValuationUsd: roundMoney(filtered.stockRows.reduce((s, r) => s + r.valuationUsd, 0)),
      stockAlertsCount: filtered.stockAlerts.length,
      batchAlertsCount: filtered.batchAlerts.length,
      unfilteredTotalValuationUsd,
    },
  };
}
