import { EntityManager } from 'typeorm';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Eventuality, EventualityStatus } from '../../eventualities/entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../../eventualities/entities/eventuality-extraction-detail.entity';
import {
  EventualityMovement,
  MovementCategory,
} from '../../eventualities/entities/eventuality-movement.entity';
import { InventoryProduct } from '../../inventory/entities/inventory-product.entity';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import type { DeductStockFefoResult } from '../../inventory/services/inventory-stock.service';
import {
  buildNursingItemDisplayName,
  calculateNursingCoverageCharge,
} from './nursing-treatment.helper';

export interface RecordSircaDeductionDetailsParams {
  readonly eventualityId: string;
  readonly category: ConsumptionCategory;
  readonly deduction: DeductStockFefoResult;
  readonly appliedFactor: number;
  readonly fallbackItemName?: string;
}

export interface RecordedSircaDeductionResult {
  readonly details: EventualityExtractionDetail[];
  readonly totalCost: number;
  readonly totalCoverageRequested: number;
}

/**
 * Crea filas `eventuality_extraction_details` con origen `SIRCA_INVENTORY` por cada movimiento FEFO.
 */
export async function recordSircaExtractionDetailsInTx(
  em: EntityManager,
  params: RecordSircaDeductionDetailsParams,
): Promise<RecordedSircaDeductionResult> {
  const product = await em.getRepository(InventoryProduct).findOne({
    where: { id: params.deduction.variant.productId },
  });
  const isCoveredByPolicy = product?.isCoveredByPolicy ?? true;
  const itemName =
    product?.name !== undefined
      ? buildNursingItemDisplayName(product.name, params.deduction.variant)
      : params.fallbackItemName || params.deduction.variant.sku;

  const detailRepo = em.getRepository(EventualityExtractionDetail);
  const details: EventualityExtractionDetail[] = [];
  let totalCost = 0;
  let totalCoverageRequested = 0;

  for (const movement of params.deduction.movements) {
    const qty = roundQuantity(Number(movement.quantity));
    const pricing = calculateNursingCoverageCharge({
      unitCost: Number(movement.unitCost),
      variantSalePrice: params.deduction.variant.salePrice,
      appliedFactor: params.appliedFactor,
      isCoveredByPolicy,
      quantity: qty,
    });
    const saved = await detailRepo.save(
      detailRepo.create({
        eventualityId: params.eventualityId,
        category: params.category,
        itemName,
        quantity: qty,
        unitCost: pricing.unitCost,
        totalCost: pricing.totalCost,
        calculatedSalePrice: pricing.calculatedSalePrice,
        status: ExtractionStatus.ADDED,
        sourceType: ExtractionSourceType.SIRCA_INVENTORY,
        inventoryVariantId: params.deduction.variant.id,
        inventoryMovementId: movement.id,
        returnedQuantity: 0,
      }),
    );
    details.push(saved);
    totalCost = roundMoney(totalCost + pricing.totalCost);
    totalCoverageRequested = roundMoney(totalCoverageRequested + pricing.coveredCharge);
  }

  return { details, totalCost, totalCoverageRequested };
}

/**
 * Registra movimientos contables de cobertura cuando se aplica una orden sobre una eventualidad ya cerrada.
 */
export async function recordClosedEventualityNursingMovementsInTx(
  em: EntityManager,
  params: {
    readonly eventualityId: string;
    readonly coveragePeriodId: string;
    readonly orderNumber: string;
    readonly medCost: number;
    readonly matCost: number;
    readonly medCoverageReq: number;
    readonly matCoverageReq: number;
    readonly actualCoverageAdded: number;
  },
): Promise<void> {
  const totalReq = roundMoney(params.medCoverageReq + params.matCoverageReq);
  const ratio = totalReq > 0 ? params.actualCoverageAdded / totalReq : 0;
  const medDeducted = roundMoney(params.medCoverageReq * ratio);
  const matDeducted = roundMoney(Math.max(0, params.actualCoverageAdded - medDeducted));

  const movRepo = em.getRepository(EventualityMovement);
  if (params.medCost > 0 || medDeducted > 0) {
    await movRepo.save(
      movRepo.create({
        eventualityId: params.eventualityId,
        coveragePeriodId: params.coveragePeriodId,
        category: MovementCategory.MEDICAMENTO,
        description: `Aplicación enfermería ${params.orderNumber} (Medicamentos)`,
        costAmount: roundMoney(params.medCost),
        coverageDeductedAmount: medDeducted,
        consumesLimit: true,
      }),
    );
  }
  if (params.matCost > 0 || matDeducted > 0) {
    await movRepo.save(
      movRepo.create({
        eventualityId: params.eventualityId,
        coveragePeriodId: params.coveragePeriodId,
        category: MovementCategory.MATERIAL,
        description: `Aplicación enfermería ${params.orderNumber} (Materiales médicos)`,
        costAmount: roundMoney(params.matCost),
        coverageDeductedAmount: matDeducted,
        consumesLimit: true,
      }),
    );
  }
}

/**
 * Aplica el cargo de cobertura sobre `ContractCoveragePeriod` y actualiza la eventualidad
 * (reserva dinámica para eventualidades abiertas o consolidación directa si ya estaba cerrada).
 */
export async function applyNursingCoverageChargeInTx(
  em: EntityManager,
  coveragePeriodService: CoveragePeriodService,
  params: {
    readonly eventuality: Eventuality;
    readonly orderNumber: string;
    readonly medTotals: { totalCost: number; totalCoverageRequested: number };
    readonly matTotals: { totalCost: number; totalCoverageRequested: number };
    readonly totalInventoryCost: number;
    readonly totalCoverageRequested: number;
  },
): Promise<number> {
  const { eventuality, totalCoverageRequested, totalInventoryCost } = params;
  let coverageAdded = 0;

  if (totalCoverageRequested > 0) {
    if (eventuality.status !== EventualityStatus.CLOSED) {
      const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
      const capRes = await coveragePeriodService.updateLockedCoverageWithCap(
        eventuality.coveragePeriodId,
        oldLocked,
        roundMoney(oldLocked + totalCoverageRequested),
        em,
      );
      coverageAdded = roundMoney(Math.max(0, capRes.actualLockedAmount - oldLocked));
      eventuality.reservedCoverageAmount = capRes.actualLockedAmount;
      eventuality.totalCoverageDeducted = capRes.actualLockedAmount;
    } else {
      const capRes = await coveragePeriodService.updateLockedCoverageWithCap(
        eventuality.coveragePeriodId,
        0,
        totalCoverageRequested,
        em,
      );
      coverageAdded = roundMoney(capRes.actualLockedAmount);
      if (coverageAdded > 0) {
        await coveragePeriodService.releaseAndDeductCoverage(
          eventuality.coveragePeriodId,
          coverageAdded,
          coverageAdded,
          em,
        );
      }
      eventuality.totalCoverageDeducted = roundMoney(
        Number(eventuality.totalCoverageDeducted || 0) + coverageAdded,
      );
      await recordClosedEventualityNursingMovementsInTx(em, {
        eventualityId: eventuality.id,
        coveragePeriodId: eventuality.coveragePeriodId,
        orderNumber: params.orderNumber,
        medCost: params.medTotals.totalCost,
        matCost: params.matTotals.totalCost,
        medCoverageReq: params.medTotals.totalCoverageRequested,
        matCoverageReq: params.matTotals.totalCoverageRequested,
        actualCoverageAdded: coverageAdded,
      });
    }
  }

  eventuality.totalCost = roundMoney(Number(eventuality.totalCost || 0) + totalInventoryCost);
  await em.getRepository(Eventuality).save(eventuality);
  return coverageAdded;
}
