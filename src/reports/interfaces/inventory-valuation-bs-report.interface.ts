import type { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import type { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import type { FiscalCompanyHeader } from '../helpers/inventory-valuation-bs-fiscal.helper';

export interface InventoryValuationBsVariantRow {
  readonly variantId: string;
  readonly code: string;
  readonly sku: string;
  readonly alternativeCode: string | null;
  readonly batchNumber: string;
  readonly productName: string;
  readonly description: string;
  readonly productType: InventoryProductType;
  readonly categoryName: string;
  readonly presentationLabel: string;
  readonly unitOfMeasure: string;
  readonly layerUnitCostBs: number;
  readonly unitCostUsd: number;
  readonly unitCostBs: number;
  readonly openingStock: number;
  readonly openingUnitCostBs: number;
  readonly openingValueUsd: number;
  readonly openingValueBs: number;
  readonly entriesQty: number;
  readonly entriesUnitCostBs: number;
  readonly entriesValueUsd: number;
  readonly entriesValueBs: number;
  readonly exitsQty: number;
  readonly exitsUnitCostBs: number;
  readonly exitsValueUsd: number;
  readonly exitsValueBs: number;
  readonly selfConsumptionQty: number;
  readonly selfConsumptionValueBs: number;
  readonly closingStock: number;
  readonly closingValueUsd: number;
  readonly closingValueBs: number;
  readonly isNewEntryInPeriod: boolean;
}

export interface InventoryValuationBsMovementDetail {
  readonly movementId: string;
  readonly dateFormatted: string;
  readonly warehouseName: string;
  readonly code: string;
  readonly sku: string;
  readonly productName: string;
  readonly batchNumber: string;
  readonly movementType: InventoryMovementType;
  readonly direction: 'ENTRY' | 'EXIT' | 'INTERNAL_IGNORE';
  readonly directionLabel: string;
  readonly quantity: number;
  readonly unitCostBs: number;
  readonly totalCostBs: number;
  readonly exchangeRate: number | null;
  readonly reasonOrNotes: string;
}

export interface InventoryValuationBsSummary {
  readonly totalLayers: number;
  readonly totalVariants: number;
  readonly totalOpeningStock: number;
  readonly totalOpeningValueBs: number;
  readonly totalOpeningValueUsd: number;
  readonly totalEntriesQty: number;
  readonly totalEntriesValueBs: number;
  readonly totalEntriesValueUsd: number;
  readonly totalExitsQty: number;
  readonly totalExitsValueBs: number;
  readonly totalExitsValueUsd: number;
  readonly totalSelfConsumptionQty: number;
  readonly totalSelfConsumptionValueBs: number;
  readonly totalClosingStock: number;
  readonly totalClosingValueBs: number;
  readonly totalClosingValueUsd: number;
}

export interface InventoryValuationBsReportData {
  readonly startDateFormatted: string;
  readonly endDateFormatted: string;
  readonly filtersSummary: string;
  readonly generatedAt: string;
  readonly fiscalHeader: FiscalCompanyHeader;
  readonly headerPeriodLabel: string;
  readonly sheetName: string;
  readonly warehouseLabel: string;
  readonly warehouseCode: string | null;
  readonly rows: readonly InventoryValuationBsVariantRow[];
  readonly movementDetails: readonly InventoryValuationBsMovementDetail[];
  readonly summary: InventoryValuationBsSummary;
}
