import { InventoryBatchStatus } from '../../inventory/entities/inventory-batch.entity';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';

export type StockAlertLevel = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'OK';
export type BatchAlertLevel = 'EXPIRED' | 'QUARANTINE' | 'EXPIRING_SOON' | 'VALID' | 'NO_EXPIRY';
export type InventoryAlertFilter =
  'ALL' | 'ALERTS_ONLY' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRING_SOON' | 'EXPIRED';

export interface ConsolidatedVariantInput {
  readonly id: string;
  readonly sku: string;
  readonly productCode: string;
  readonly productName: string;
  readonly productType: InventoryProductType;
  readonly categoryName: string;
  readonly presentationLabel: string;
  readonly unitOfMeasure: string;
  readonly storageLocation: string;
  readonly currentStock: number;
  readonly minStock: number;
  readonly unitCost: number;
}

export interface ConsolidatedBatchInput {
  readonly id: string;
  readonly variantId: string;
  readonly warehouseId?: string;
  readonly warehouseName?: string | null;
  readonly batchNumber: string;
  readonly commercialBrand?: string | null;
  readonly expirationDate?: Date | string | null;
  readonly availableQuantity: number;
  readonly unitCost: number;
  readonly status: InventoryBatchStatus;
}

export interface KardexMovementInput {
  readonly id: string;
  readonly movementType: InventoryMovementType;
  readonly warehouseName?: string | null;
  readonly sku: string;
  readonly productName: string;
  readonly batchNumber?: string | null;
  readonly quantity: number;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly unitCost: number;
  readonly reasonOrNotes?: string | null;
  readonly createdAt: Date;
}

export interface ConsolidatedStockRow {
  readonly variantId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly productTypeLabel: string;
  readonly categoryName: string;
  readonly sku: string;
  readonly presentationLabel: string;
  readonly unitOfMeasure: string;
  readonly storageLocation: string;
  readonly currentStock: number;
  readonly minStock: number;
  readonly unitCost: number;
  readonly valuationUsd: number;
  readonly stockAlert: StockAlertLevel;
  readonly stockAlertLabel: string;
  readonly activeBatchesSummary: string;
}

export interface StockAlertRow {
  readonly variantId: string;
  readonly sku: string;
  readonly productName: string;
  readonly categoryName: string;
  readonly currentStock: number;
  readonly minStock: number;
  readonly deficit: number;
  readonly severity: 'OUT_OF_STOCK' | 'LOW_STOCK';
  readonly severityLabel: string;
}

export interface BatchAlertRow {
  readonly batchId: string;
  readonly variantId: string;
  readonly warehouseName?: string;
  readonly sku: string;
  readonly productName: string;
  readonly batchNumber: string;
  readonly commercialBrand: string;
  readonly expirationDateFormatted: string;
  readonly daysToExpire: number | null;
  readonly availableQuantity: number;
  readonly alertLevel: 'EXPIRED' | 'QUARANTINE' | 'EXPIRING_SOON';
  readonly alertLabel: string;
}

export interface KardexReportRow {
  readonly id: string;
  readonly dateFormatted: string;
  readonly warehouseName?: string;
  readonly movementType: InventoryMovementType;
  readonly movementTypeLabel: string;
  readonly direction: 'ENTRADA' | 'SALIDA';
  readonly sku: string;
  readonly productName: string;
  readonly batchNumber: string;
  readonly quantity: number;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly unitCost: number;
  readonly totalCost: number;
  readonly reasonOrNotes: string;
}

export interface ConsolidatedStockAndAlertsResult {
  readonly stockRows: readonly ConsolidatedStockRow[];
  readonly stockAlerts: readonly StockAlertRow[];
  readonly batchAlerts: readonly BatchAlertRow[];
  readonly summary: {
    readonly totalVariants: number;
    readonly totalValuationUsd: number;
    readonly stockAlertsCount: number;
    readonly batchAlertsCount: number;
    readonly unfilteredTotalValuationUsd: number;
  };
}

export interface KardexReportSummary {
  readonly totalMovements: number;
  readonly totalEntriesQty: number;
  readonly totalExitsQty: number;
  readonly totalReturnsQty: number;
  readonly totalAdjustmentsInQty: number;
  readonly totalAdjustmentsOutQty: number;
  readonly totalQuarantineInQty: number;
  readonly totalQuarantineOutQty: number;
  readonly totalEntriesCost: number;
  readonly totalExitsCost: number;
  readonly countByType: Record<InventoryMovementType, number>;
}
