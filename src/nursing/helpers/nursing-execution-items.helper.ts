import { EntityManager } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ConsumptionCategory } from '../../eventualities/entities/eventuality-extraction-detail.entity';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProduct } from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { roundMoney } from '../../inventory/helpers/inventory-domain.helper';
import { InventoryStockService } from '../../inventory/services/inventory-stock.service';
import { TreatmentApplicationMaterial } from '../entities/treatment-application-material.entity';
import { TreatmentApplicationOrder } from '../entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from '../entities/treatment-application-order-item.entity';
import { recordSircaExtractionDetailsInTx } from './nursing-execution-tx.helper';
import {
  buildNursingItemDisplayName,
  type NormalizedAppliedItem,
  type NormalizedMaterialUsage,
} from './nursing-treatment.helper';

export interface NursingTotals {
  readonly totalCost: number;
  readonly totalCoverageRequested: number;
  readonly firstMovementId?: string | null;
}

/**
 * Procesa los medicamentos aplicados/omitidos de una orden, ejecutando FEFO cuando aplica.
 */
export async function processAppliedMedicationsInTx(
  em: EntityManager,
  inventoryStockService: InventoryStockService,
  params: {
    readonly order: TreatmentApplicationOrder;
    readonly orderItems: TreatmentApplicationOrderItem[];
    readonly normalizedApplied: readonly NormalizedAppliedItem[];
    readonly appliedFactor: number;
    readonly warehouseId: string;
    readonly userId: string;
  },
): Promise<NursingTotals> {
  const { order, orderItems, normalizedApplied, appliedFactor, warehouseId, userId } = params;
  const appliedMap = new Map(normalizedApplied.map((i) => [i.orderItemId, i]));
  const itemRepo = em.getRepository(TreatmentApplicationOrderItem);
  const ordered = [...orderItems].sort((a, b) =>
    (a.inventoryVariantId ?? '').localeCompare(b.inventoryVariantId ?? ''),
  );

  let totalCost = 0;
  let totalCoverageRequested = 0;
  let firstMovementId: string | null = null;
  for (const item of ordered) {
    const input = appliedMap.get(item.id);
    if (!input || !input.isApplied || input.quantityApplied <= 0) {
      item.isApplied = false;
      item.quantityApplied = 0;
      item.unitCost = 0;
      item.totalCost = 0;
      await itemRepo.save(item);
      continue;
    }

    if (!item.inventoryVariantId) {
      item.isApplied = true;
      item.quantityApplied = input.quantityApplied;
      item.unitCost = 0;
      item.totalCost = 0;
      await itemRepo.save(item);
      continue;
    }

    const deduction = await inventoryStockService.deductStockFefoWithinTransaction(em, {
      variantId: item.inventoryVariantId,
      warehouseId,
      quantity: input.quantityApplied,
      movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
      eventualityId: order.eventualityId,
      reasonOrNotes: `Aplicación enfermería ${order.orderNumber} - ${item.medicationName}`,
      userId,
      excludeExpired: true,
    });
    const recorded = await recordSircaExtractionDetailsInTx(em, {
      eventualityId: order.eventualityId,
      category: ConsumptionCategory.MEDICAMENTO,
      deduction,
      appliedFactor,
      fallbackItemName: item.medicationName,
    });

    item.isApplied = true;
    item.quantityApplied = input.quantityApplied;
    item.unitCost = deduction.weightedUnitCost;
    item.totalCost = deduction.totalCost;
    item.inventoryMovementId = deduction.movements[0]?.id ?? null;
    item.extractionDetailId = recorded.details[0]?.id ?? null;
    await itemRepo.save(item);

    if (!firstMovementId && deduction.movements[0]?.id) {
      firstMovementId = deduction.movements[0].id;
    }
    totalCost = roundMoney(totalCost + recorded.totalCost);
    totalCoverageRequested = roundMoney(totalCoverageRequested + recorded.totalCoverageRequested);
  }
  return { totalCost, totalCoverageRequested, firstMovementId };
}

/**
 * Valida, descuenta por FEFO y persiste los materiales médicos consumidos en enfermería.
 */
export async function processMaterialsInTx(
  em: EntityManager,
  inventoryStockService: InventoryStockService,
  params: {
    readonly order: TreatmentApplicationOrder;
    readonly materials: readonly NormalizedMaterialUsage[];
    readonly appliedFactor: number;
    readonly warehouseId: string;
    readonly userId: string;
  },
): Promise<NursingTotals> {
  const { order, materials, appliedFactor, warehouseId, userId } = params;
  const sorted = [...materials].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const variantRepo = em.getRepository(InventoryProductVariant);
  const productRepo = em.getRepository(InventoryProduct);
  const matRepo = em.getRepository(TreatmentApplicationMaterial);

  let totalCost = 0;
  let totalCoverageRequested = 0;
  let firstMovementId: string | null = null;
  for (const mat of sorted) {
    const variant = await variantRepo.findOne({ where: { id: mat.variantId } });
    if (!variant) throw new EntityNotFoundException('InventoryProductVariant', mat.variantId);
    const product = await productRepo.findOne({ where: { id: variant.productId } });
    if (!variant.isActive || product?.isActive === false) {
      throw new InvalidDomainOperationException(
        `El material "${variant.sku}" está inactivo y no puede consumirse en enfermería.`,
      );
    }

    const deduction = await inventoryStockService.deductStockFefoWithinTransaction(em, {
      variantId: mat.variantId,
      warehouseId,
      quantity: mat.quantityUsed,
      movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
      eventualityId: order.eventualityId,
      reasonOrNotes: mat.notes ?? `Material enfermería ${order.orderNumber}`,
      userId,
      excludeExpired: true,
    });
    const materialName = buildNursingItemDisplayName(product?.name, variant);
    const recorded = await recordSircaExtractionDetailsInTx(em, {
      eventualityId: order.eventualityId,
      category: ConsumptionCategory.MATERIAL,
      deduction,
      appliedFactor,
      fallbackItemName: materialName,
    });

    await matRepo.save(
      matRepo.create({
        orderId: order.id,
        inventoryVariantId: mat.variantId,
        materialName,
        quantityUsed: mat.quantityUsed,
        unitCost: deduction.weightedUnitCost,
        totalCost: deduction.totalCost,
        inventoryMovementId: deduction.movements[0]?.id ?? null,
        extractionDetailId: recorded.details[0]?.id ?? null,
        notes: mat.notes ?? null,
      }),
    );

    if (!firstMovementId && deduction.movements[0]?.id) {
      firstMovementId = deduction.movements[0].id;
    }
    totalCost = roundMoney(totalCost + recorded.totalCost);
    totalCoverageRequested = roundMoney(totalCoverageRequested + recorded.totalCoverageRequested);
  }
  return { totalCost, totalCoverageRequested, firstMovementId };
}
