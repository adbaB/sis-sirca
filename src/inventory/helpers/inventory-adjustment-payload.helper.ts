import {
  InventoryAdjustmentDocument,
  InventoryAdjustmentReasonCategory,
} from '../entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentItem } from '../entities/inventory-adjustment-item.entity';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import type { CreateInventoryAdjustmentItemDto } from '../dto/create-inventory-adjustment.dto';
import type {
  AdjustmentLineMetrics,
  BatchStatusTransitionPlan,
} from './inventory-adjustment.helper';
import { roundMoney } from './inventory-domain.helper';

export function buildAdjustmentDocPayload(
  documentNumber: string,
  warehouseId: string,
  reasonCategory: InventoryAdjustmentReasonCategory,
  reasonNotes: string,
  userId: string,
): Partial<InventoryAdjustmentDocument> {
  return {
    documentNumber,
    warehouseId,
    adjustmentDate: new Date(),
    reasonCategory,
    reasonNotes,
    totalPositiveUnits: 0,
    totalNegativeUnits: 0,
    netCostImpact: 0,
    performedByUserId: userId,
  };
}

export function buildAdjustmentBatchPayload(
  variantId: string,
  warehouseId: string,
  documentNumber: string,
  lineIndex: number,
  lineDto: CreateInventoryAdjustmentItemDto,
  metrics: AdjustmentLineMetrics,
) {
  return {
    variantId,
    warehouseId,
    batchNumber: lineDto.newBatchNumber ?? `${documentNumber}-${lineIndex + 1}`,
    commercialBrand: lineDto.commercialBrand ?? null,
    expirationDate: lineDto.expirationDate ?? null,
    initialQuantity: metrics.deltaQuantity,
    availableQuantity: metrics.deltaQuantity,
    unitCost: metrics.unitCost,
    status: InventoryBatchStatus.ACTIVE,
  };
}

export function buildAdjustmentEntryMovementPayload(params: {
  variantId: string;
  batchId: string;
  warehouseId: string;
  metrics: AdjustmentLineMetrics;
  stockAfter: number;
  documentNumber: string;
  globalNotes: string;
  lineNotes?: string;
  userId: string;
}) {
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    warehouseId: params.warehouseId,
    movementType: InventoryMovementType.ENTRY_ADJUSTMENT,
    quantity: params.metrics.deltaQuantity,
    stockBefore: params.metrics.theoreticalStock,
    stockAfter: params.stockAfter,
    unitCost: params.metrics.unitCost,
    performedByUserId: params.userId,
    reasonOrNotes: params.lineNotes ?? `${params.documentNumber}: ${params.globalNotes}`,
  };
}

export function buildAdjustmentItemFromMetrics(
  adjustmentDocumentId: string,
  variantId: string,
  batchId: string | null,
  metrics: AdjustmentLineMetrics,
  movementId: string | null,
  notes?: string | null,
  overrideQty?: number,
  overrideCost?: number,
): Partial<InventoryAdjustmentItem> {
  return {
    adjustmentDocumentId,
    variantId,
    batchId,
    direction: metrics.direction,
    theoreticalStock: metrics.theoreticalStock,
    physicalStock: metrics.physicalStock,
    deltaQuantity: overrideQty ?? metrics.deltaQuantity,
    unitCost: overrideCost ?? metrics.unitCost,
    movementId,
    notes: notes ?? null,
  };
}

export function buildBatchStatusMovementPayload(params: {
  variantId: string;
  batchId: string;
  warehouseId: string;
  batchUnitCost: number;
  plan: BatchStatusTransitionPlan;
  stockBefore?: number;
  stockAfter?: number;
  reason: string;
  userId?: string;
}) {
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    warehouseId: params.warehouseId,
    movementType: params.plan.movementType,
    quantity: params.plan.movementQuantity,
    stockBefore: params.stockBefore ?? params.plan.stockBefore,
    stockAfter: params.stockAfter ?? params.plan.stockAfter,
    unitCost: roundMoney(Number(params.batchUnitCost)),
    performedByUserId: params.userId ?? null,
    reasonOrNotes: params.reason,
  };
}
