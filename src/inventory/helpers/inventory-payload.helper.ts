import type { CreateInventoryVariantInputDto } from '../dto/create-inventory-product.dto';
import type { RegisterBatchEntryDto } from '../dto/inventory-stock.dto';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import type {
  InventoryMovement,
  InventoryMovementType,
} from '../entities/inventory-movement.entity';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import type { BoxConversionResult } from './inventory-conversion.helper';
import { computeTotalCostBs, type ResolvedBolivaresCost } from './inventory-bolivares.helper';
import { type FefoBatchAllocation, roundMoney, roundQuantity } from './inventory-domain.helper';
import { type NormalizedVariantUsageConfig } from './inventory-usage.helper';

export interface DeductStockFefoParams {
  readonly variantId: string;
  readonly warehouseId?: string;
  readonly quantity: number;
  readonly movementType: InventoryMovementType;
  readonly reasonOrNotes: string;
  readonly userId?: string;
  readonly eventualityId?: string;
  readonly batchId?: string;
  readonly excludeExpired?: boolean;
}

export interface DeductStockFefoResult {
  readonly variant: InventoryProductVariant;
  readonly movements: InventoryMovement[];
  readonly weightedUnitCost: number;
  readonly totalCost: number;
}

export function buildBatchEntryDefaultNote(
  dto: RegisterBatchEntryDto,
  conversion: BoxConversionResult,
  unitOfMeasure: string,
): string {
  if (dto.notes) return dto.notes;
  if (dto.boxesCount && dto.boxesCount > 0) {
    return `Ingreso de ${dto.boxesCount} caja(s) x ${conversion.unitsPerBox} = ${conversion.totalUnits} ${unitOfMeasure} (Lote ${dto.batchNumber})`;
  }
  return `Ingreso de lote ${dto.batchNumber}`;
}

export function buildBatchCreationPayload(
  variantId: string,
  dto: RegisterBatchEntryDto,
  conversion: BoxConversionResult,
  warehouseId: string,
  bolivaresCost?: ResolvedBolivaresCost,
) {
  return {
    variantId,
    warehouseId,
    batchNumber: dto.batchNumber,
    commercialBrand: dto.commercialBrand ?? null,
    manufacturer: dto.manufacturer ?? null,
    expirationDate: dto.expirationDate ?? null,
    initialQuantity: conversion.totalUnits,
    availableQuantity: conversion.totalUnits,
    unitCost: bolivaresCost?.unitCostUsd ?? conversion.unitCost,
    unitCostBs: bolivaresCost?.unitCostBs ?? 0,
    exchangeRate: bolivaresCost?.exchangeRate ?? null,
    supplierName: dto.supplierName ?? null,
    invoiceReference: dto.invoiceReference ?? null,
    status: InventoryBatchStatus.ACTIVE,
  };
}

export interface EntryMovementParams {
  readonly variantId: string;
  readonly batchId: string;
  readonly warehouseId: string;
  readonly transferId?: string | null;
  readonly movementType: InventoryMovementType;
  readonly conversion: BoxConversionResult;
  readonly unitCostBs?: number;
  readonly exchangeRate?: number | null;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly reasonOrNotes: string;
  readonly userId?: string;
}

export function buildEntryMovementPayload(params: EntryMovementParams) {
  const unitCostBs = roundMoney(Number(params.unitCostBs ?? 0));
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    warehouseId: params.warehouseId,
    transferId: params.transferId ?? null,
    movementType: params.movementType,
    quantity: params.conversion.totalUnits,
    stockBefore: params.stockBefore,
    stockAfter: params.stockAfter,
    unitCost: params.conversion.unitCost,
    unitCostBs,
    totalCostBs: computeTotalCostBs(params.conversion.totalUnits, unitCostBs),
    exchangeRate: params.exchangeRate ?? null,
    performedByUserId: params.userId ?? null,
    reasonOrNotes: params.reasonOrNotes,
  };
}

export interface ExitMovementParams {
  readonly variantId: string;
  readonly batchId: string;
  readonly warehouseId: string;
  readonly transferId?: string | null;
  readonly allocation: FefoBatchAllocation;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly movementType: InventoryMovementType;
  readonly eventualityId?: string;
  readonly reasonOrNotes: string;
  readonly userId?: string;
}

export function buildExitMovementPayload(params: ExitMovementParams) {
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    warehouseId: params.warehouseId,
    transferId: params.transferId ?? null,
    movementType: params.movementType,
    quantity: params.allocation.deductQuantity,
    stockBefore: params.stockBefore,
    stockAfter: params.stockAfter,
    unitCost: params.allocation.unitCost,
    unitCostBs: params.allocation.unitCostBs,
    totalCostBs: computeTotalCostBs(params.allocation.deductQuantity, params.allocation.unitCostBs),
    exchangeRate: params.allocation.exchangeRate ?? null,
    eventualityId: params.eventualityId ?? null,
    performedByUserId: params.userId ?? null,
    reasonOrNotes: params.reasonOrNotes,
  };
}

export function buildNewVariantPayload(
  productId: string,
  sku: string,
  dto: CreateInventoryVariantInputDto,
  resolvedConc: string | null,
  unitsPerBox: number,
  unitCost: number,
  usageConfig?: NormalizedVariantUsageConfig,
  unitCostBs = 0,
  salePriceBs: number | null = null,
) {
  return {
    productId,
    sku,
    alternativeCode: dto.alternativeCode ?? null,
    barcode: dto.barcode ?? null,
    sanitaryRegistry: dto.sanitaryRegistry ?? null,
    ingredientConcentrations: dto.ingredientConcentrations ?? null,
    concentration: resolvedConc,
    presentation: dto.presentation ?? null,
    administrationRoute: dto.administrationRoute ?? null,
    sizeOrGauge: dto.sizeOrGauge ?? null,
    unitOfMeasure: dto.unitOfMeasure,
    unitsPerBox,
    isMeasurable: usageConfig?.isMeasurable ?? false,
    contentPerUnit: usageConfig?.contentPerUnit ?? null,
    usageUnit: usageConfig?.usageUnit ?? null,
    defaultUsageQuantity: usageConfig?.defaultUsageQuantity ?? null,
    storageLocation: dto.storageLocation ?? null,
    unitCost,
    unitCostBs: roundMoney(unitCostBs),
    salePrice:
      dto.salePrice !== undefined && dto.salePrice !== null ? roundMoney(dto.salePrice) : null,
    salePriceBs: salePriceBs !== null && salePriceBs !== undefined ? roundMoney(salePriceBs) : null,
    currentStock: 0,
    minStock: roundQuantity(dto.minStock ?? 0),
    maxStock:
      dto.maxStock !== undefined && dto.maxStock !== null ? roundQuantity(dto.maxStock) : null,
    isActive: true,
  };
}

export function buildInitialBatchEntryDto(
  variantId: string,
  dto: CreateInventoryVariantInputDto,
  unitsPerBox: number,
  unitCost: number,
): RegisterBatchEntryDto | null {
  const entries = buildInitialBatchEntryDtos(variantId, dto, unitsPerBox, unitCost);
  return entries[0] ?? null;
}

export function buildInitialBatchEntryDtos(
  variantId: string,
  dto: CreateInventoryVariantInputDto,
  unitsPerBox: number,
  unitCost: number,
): RegisterBatchEntryDto[] {
  const rawBatches = [
    ...(dto.initialBatches ?? []),
    ...(dto.initialBatch ? [dto.initialBatch] : []),
  ];

  return rawBatches
    .filter((batch) => (batch.quantity ?? 0) > 0 || (batch.boxesCount ?? 0) > 0)
    .map((batch) => ({
      variantId,
      warehouseId: batch.warehouseId,
      batchNumber: batch.batchNumber,
      commercialBrand: batch.commercialBrand,
      manufacturer: batch.manufacturer,
      expirationDate: batch.expirationDate,
      quantity: batch.quantity,
      boxesCount: batch.boxesCount,
      unitsPerBox: batch.unitsPerBox ?? unitsPerBox,
      costPerBox: batch.costPerBox ?? (batch.unitCost !== undefined ? undefined : dto.boxCost),
      unitCost: batch.unitCost ?? unitCost,
      unitCostBs: batch.unitCostBs ?? dto.unitCostBs,
      costPerBoxBs: batch.costPerBoxBs,
      exchangeRate: batch.exchangeRate ?? dto.exchangeRate,
      supplierName: batch.supplierName,
      invoiceReference: batch.invoiceReference,
      notes: 'Stock inicial al crear variante/producto',
    }));
}
