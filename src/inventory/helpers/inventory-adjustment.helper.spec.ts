import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import {
  computeAdjustmentLineMetrics,
  evaluateBatchStatusTransition,
  summarizeAdjustmentDocument,
} from './inventory-adjustment.helper';

describe('inventory-adjustment.helper', () => {
  describe('computeAdjustmentLineMetrics', () => {
    it('calcula delta y costo positivo cuando physicalStock > theoreticalStock', () => {
      const result = computeAdjustmentLineMetrics({
        direction: InventoryAdjustmentDirection.POSITIVE,
        theoreticalStock: 10.25,
        physicalStock: 15.5,
        explicitUnitCost: 2.345,
        fallbackUnitCost: 1.0,
      });

      expect(result).toEqual({
        direction: InventoryAdjustmentDirection.POSITIVE,
        theoreticalStock: 10.25,
        physicalStock: 15.5,
        deltaQuantity: 5.25,
        unitCost: 2.35,
        costImpact: 12.34,
      });
    });

    it('calcula delta y costo negativo usando fallbackUnitCost si no hay explicitUnitCost', () => {
      const result = computeAdjustmentLineMetrics({
        direction: InventoryAdjustmentDirection.NEGATIVE,
        theoreticalStock: 20,
        physicalStock: 14.5,
        fallbackUnitCost: 3.2,
      });

      expect(result).toEqual({
        direction: InventoryAdjustmentDirection.NEGATIVE,
        theoreticalStock: 20,
        physicalStock: 14.5,
        deltaQuantity: 5.5,
        unitCost: 3.2,
        costImpact: -17.6,
      });
    });

    it('rechaza physicalStock negativo o delta incoherente con direction', () => {
      expect(() =>
        computeAdjustmentLineMetrics({
          direction: InventoryAdjustmentDirection.NEGATIVE,
          theoreticalStock: 10,
          physicalStock: -1,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        computeAdjustmentLineMetrics({
          direction: InventoryAdjustmentDirection.POSITIVE,
          theoreticalStock: 10,
          physicalStock: 10,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        computeAdjustmentLineMetrics({
          direction: InventoryAdjustmentDirection.POSITIVE,
          theoreticalStock: 10,
          physicalStock: 8,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        computeAdjustmentLineMetrics({
          direction: InventoryAdjustmentDirection.NEGATIVE,
          theoreticalStock: 10,
          physicalStock: 12,
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('summarizeAdjustmentDocument', () => {
    it('agrega totalPositiveUnits, totalNegativeUnits y netCostImpact firmado', () => {
      const summary = summarizeAdjustmentDocument([
        { direction: InventoryAdjustmentDirection.POSITIVE, deltaQuantity: 5, unitCost: 2.5 },
        { direction: InventoryAdjustmentDirection.NEGATIVE, deltaQuantity: 3, unitCost: 1.5 },
        { direction: InventoryAdjustmentDirection.NEGATIVE, deltaQuantity: 2.5, unitCost: 4.0 },
      ]);

      expect(summary).toEqual({
        totalPositiveUnits: 5,
        totalNegativeUnits: 5.5,
        netCostImpact: -2,
        netCostImpactBs: 0,
      });
    });
  });

  describe('evaluateBatchStatusTransition', () => {
    const refDate = new Date('2026-11-27T12:00:00Z');

    it('permite ACTIVE -> QUARANTINE descontando availableQuantity del stock usable', () => {
      const plan = evaluateBatchStatusTransition({
        currentStatus: InventoryBatchStatus.ACTIVE,
        targetStatus: InventoryBatchStatus.QUARANTINE,
        availableQuantity: 8,
        currentVariantStock: 20,
        expirationDate: '2027-06-01',
        referenceDate: refDate,
      });

      expect(plan).toEqual({
        nextBatchStatus: InventoryBatchStatus.QUARANTINE,
        nextBatchAvailableQuantity: 8,
        stockBefore: 20,
        stockAfter: 12,
        movementType: InventoryMovementType.QUARANTINE_IN,
        movementQuantity: 8,
      });
    });

    it('permite QUARANTINE -> ACTIVE si no está vencido restaurando stock usable', () => {
      const plan = evaluateBatchStatusTransition({
        currentStatus: InventoryBatchStatus.QUARANTINE,
        targetStatus: InventoryBatchStatus.ACTIVE,
        availableQuantity: 8,
        currentVariantStock: 12,
        expirationDate: '2027-06-01',
        referenceDate: refDate,
      });

      expect(plan).toEqual({
        nextBatchStatus: InventoryBatchStatus.ACTIVE,
        nextBatchAvailableQuantity: 8,
        stockBefore: 12,
        stockAfter: 20,
        movementType: InventoryMovementType.QUARANTINE_OUT,
        movementQuantity: 8,
      });
    });

    it('permite QUARANTINE -> EXPIRED poniendo availableQuantity en 0 sin alterar currentStock', () => {
      const plan = evaluateBatchStatusTransition({
        currentStatus: InventoryBatchStatus.QUARANTINE,
        targetStatus: InventoryBatchStatus.EXPIRED,
        availableQuantity: 5,
        currentVariantStock: 12,
        expirationDate: '2026-10-01',
        referenceDate: refDate,
      });

      expect(plan).toEqual({
        nextBatchStatus: InventoryBatchStatus.EXPIRED,
        nextBatchAvailableQuantity: 0,
        stockBefore: 12,
        stockAfter: 12,
        movementType: InventoryMovementType.EXIT_EXPIRED,
        movementQuantity: 5,
      });
    });

    it('prohíbe transiciones desde DEPLETED, desde EXPIRED, o liberar lote vencido a ACTIVE', () => {
      expect(() =>
        evaluateBatchStatusTransition({
          currentStatus: InventoryBatchStatus.DEPLETED,
          targetStatus: InventoryBatchStatus.ACTIVE,
          availableQuantity: 0,
          currentVariantStock: 0,
          referenceDate: refDate,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        evaluateBatchStatusTransition({
          currentStatus: InventoryBatchStatus.EXPIRED,
          targetStatus: InventoryBatchStatus.ACTIVE,
          availableQuantity: 0,
          currentVariantStock: 0,
          referenceDate: refDate,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        evaluateBatchStatusTransition({
          currentStatus: InventoryBatchStatus.QUARANTINE,
          targetStatus: InventoryBatchStatus.ACTIVE,
          availableQuantity: 4,
          currentVariantStock: 0,
          expirationDate: '2026-11-26',
          referenceDate: refDate,
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });
});
