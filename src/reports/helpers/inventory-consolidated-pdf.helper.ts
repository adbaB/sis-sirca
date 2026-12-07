import {
  BatchAlertRow,
  ConsolidatedStockRow,
  KardexReportRow,
  KardexReportSummary,
  StockAlertRow,
} from '../interfaces/inventory-consolidated-report.interface';

const fmtUsd = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface InventoryPdfInput {
  readonly startDateFormatted: string;
  readonly endDateFormatted: string;
  readonly filtersSummary: string;
  readonly generatedAt: string;
  readonly stockRows: readonly ConsolidatedStockRow[];
  readonly stockAlerts: readonly StockAlertRow[];
  readonly batchAlerts: readonly BatchAlertRow[];
  readonly kardexRows: readonly KardexReportRow[];
  readonly kardexSummary: KardexReportSummary;
  readonly summary: {
    readonly totalVariants: number;
    readonly totalValuationUsd: number;
    readonly stockAlertsCount: number;
    readonly batchAlertsCount: number;
  };
}

export function buildInventoryPdfPayload(data: InventoryPdfInput, logo: string) {
  return {
    startDateFormatted: data.startDateFormatted,
    endDateFormatted: data.endDateFormatted,
    filtersSummary: data.filtersSummary,
    generatedAt: data.generatedAt,
    logo,
    kpis: {
      totalVariants: data.summary.totalVariants,
      totalValuationFmt: fmtUsd(data.summary.totalValuationUsd),
      stockAlertsCount: data.summary.stockAlertsCount,
      batchAlertsCount: data.summary.batchAlertsCount,
      totalMovements: data.kardexSummary.totalMovements,
      entriesQty: data.kardexSummary.totalEntriesQty,
      exitsQty: data.kardexSummary.totalExitsQty,
    },
    stockRows: data.stockRows.map((r) => ({
      ...r,
      unitCostFmt: fmtUsd(r.unitCost),
      valuationFmt: fmtUsd(r.valuationUsd),
    })),
    stockAlerts: data.stockAlerts,
    batchAlerts: data.batchAlerts.map((b) => ({
      ...b,
      daysLabel: b.daysToExpire !== null ? `${b.daysToExpire} d` : '-',
    })),
    kardexRows: data.kardexRows.map((k) => ({
      ...k,
      unitCostFmt: fmtUsd(k.unitCost),
      totalCostFmt: fmtUsd(k.totalCost),
    })),
    kardexSummary: {
      ...data.kardexSummary,
      totalEntriesCostFmt: fmtUsd(data.kardexSummary.totalEntriesCost),
      totalExitsCostFmt: fmtUsd(data.kardexSummary.totalExitsCost),
    },
    totalAlertsCount: data.summary.stockAlertsCount + data.summary.batchAlertsCount,
    hasStockRows: data.stockRows.length > 0,
    hasStockAlerts: data.stockAlerts.length > 0,
    hasBatchAlerts: data.batchAlerts.length > 0,
    hasKardexRows: data.kardexRows.length > 0,
  };
}
