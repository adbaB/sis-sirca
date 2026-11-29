import type { CreateInventoryVariantInputDto } from '../dto/create-inventory-product.dto';
import type { RegisterBatchEntryDto } from '../dto/inventory-stock.dto';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import type {
  InventoryMovement,
  InventoryMovementType,
} from '../entities/inventory-movement.entity';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import type { BoxConversionResult } from './inventory-conversion.helper';
import { type FefoBatchAllocation, roundMoney, roundQuantity } from './inventory-domain.helper';

export interface DeductStockFefoParams {
  readonly variantId: string;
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
) {
  return {
    variantId,
    batchNumber: dto.batchNumber,
    commercialBrand: dto.commercialBrand ?? null,
    manufacturer: dto.manufacturer ?? null,
    expirationDate: dto.expirationDate ?? null,
    initialQuantity: conversion.totalUnits,
    availableQuantity: conversion.totalUnits,
    unitCost: conversion.unitCost,
    supplierName: dto.supplierName ?? null,
    invoiceReference: dto.invoiceReference ?? null,
    status: InventoryBatchStatus.ACTIVE,
  };
}

export interface EntryMovementParams {
  readonly variantId: string;
  readonly batchId: string;
  readonly movementType: InventoryMovementType;
  readonly conversion: BoxConversionResult;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly reasonOrNotes: string;
  readonly userId?: string;
}

export function buildEntryMovementPayload(params: EntryMovementParams) {
  return {
    variantId: params.variantId,
    batchId: params.batchId,
    movementType: params.movementType,
    quantity: params.conversion.totalUnits,
    stockBefore: params.stockBefore,
    stockAfter: params.stockAfter,
    unitCost: params.conversion.unitCost,
    performedByUserId: params.userId ?? null,
    reasonOrNotes: params.reasonOrNotes,
  };
}

export interface ExitMovementParams {
  readonly variantId: string;
  readonly batchId: string;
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
    movementType: params.movementType,
    quantity: params.allocation.deductQuantity,
    stockBefore: params.stockBefore,
    stockAfter: params.stockAfter,
    unitCost: params.allocation.unitCost,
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
    storageLocation: dto.storageLocation ?? null,
    unitCost,
    salePrice:
      dto.salePrice !== undefined && dto.salePrice !== null ? roundMoney(dto.salePrice) : null,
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
  const hasInitialStock =
    dto.initialBatch &&
    ((dto.initialBatch.quantity ?? 0) > 0 || (dto.initialBatch.boxesCount ?? 0) > 0);
  if (!dto.initialBatch || !hasInitialStock) return null;

  return {
    variantId,
    batchNumber: dto.initialBatch.batchNumber,
    commercialBrand: dto.initialBatch.commercialBrand,
    manufacturer: dto.initialBatch.manufacturer,
    expirationDate: dto.initialBatch.expirationDate,
    quantity: dto.initialBatch.quantity,
    boxesCount: dto.initialBatch.boxesCount,
    unitsPerBox: dto.initialBatch.unitsPerBox ?? unitsPerBox,
    costPerBox:
      dto.initialBatch.costPerBox ??
      (dto.initialBatch.unitCost !== undefined ? undefined : dto.boxCost),
    unitCost: dto.initialBatch.unitCost ?? unitCost,
    supplierName: dto.initialBatch.supplierName,
    invoiceReference: dto.initialBatch.invoiceReference,
    notes: 'Stock inicial al crear variante/producto',
  };
}
