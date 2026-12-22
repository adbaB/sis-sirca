import { InventoryMovementType } from '../entities/inventory-movement.entity';
import {
  applyMovementsToOpeningState,
  buildSnapshotKey,
  classifyMovementForLedger,
  getCaracasMonthBounds,
  getDateCaracasBounds,
  getPreviousPeriodMonth,
  listPeriodMonthsBetween,
} from './inventory-period-snapshot.helper';

describe('inventory-period-snapshot.helper', () => {
  it('computes strict half-open Caracas month bounds [startAt, endExclusiveAt)', () => {
    const bounds = getCaracasMonthBounds('2026-11');
    expect(bounds.startAt.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(bounds.endExclusiveAt.toISOString()).toBe('2026-12-01T04:00:00.000Z');
    expect(getPreviousPeriodMonth('2026-01')).toBe('2025-12');
  });

  it('lists closed period months inclusively without gaps', () => {
    expect(listPeriodMonthsBetween('2026-10', '2026-12')).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(listPeriodMonthsBetween('2027-01', '2026-12')).toEqual([]);
  });

  it('computes Caracas day bounds cleanly for date range reports', () => {
    const bounds = getDateCaracasBounds('2026-12-10', '2026-12-15');
    expect(bounds.periodMonthOfStart).toBe('2026-12');
    expect(bounds.monthStartAt.toISOString()).toBe('2026-12-01T04:00:00.000Z');
    expect(bounds.startAt.toISOString()).toBe('2026-12-10T04:00:00.000Z');
    expect(bounds.endExclusiveAt.toISOString()).toBe('2026-12-16T04:00:00.000Z');
  });

  it('classifies internal transfers differently between scoped warehouse vs global view', () => {
    expect(classifyMovementForLedger(InventoryMovementType.TRANSFER_IN, 'wh-1')).toBe('ENTRY');
    expect(classifyMovementForLedger(InventoryMovementType.TRANSFER_OUT, 'wh-1')).toBe('EXIT');
    expect(classifyMovementForLedger(InventoryMovementType.TRANSFER_IN)).toBe('INTERNAL_IGNORE');
    expect(classifyMovementForLedger(InventoryMovementType.TRANSFER_OUT)).toBe('INTERNAL_IGNORE');
    expect(classifyMovementForLedger(InventoryMovementType.ENTRY_PURCHASE)).toBe('ENTRY');
    expect(classifyMovementForLedger(InventoryMovementType.EXIT_EVENTUALITY)).toBe('EXIT');
  });

  it('maintains separate cost layers per (batchNumber, layerUnitCostBs) and zeros depleted layers', () => {
    const result = applyMovementsToOpeningState(
      [
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batchNumber: 'LOT-A',
          layerUnitCostBs: 300,
          stock: 10,
          valueUsd: 50,
          valueBs: 3000,
          lastUnitCostBs: 300,
        },
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-old',
          batchNumber: 'LOT-OLD',
          layerUnitCostBs: 250,
          stock: 2,
          valueUsd: 8,
          valueBs: 500,
          lastUnitCostBs: 250,
        },
      ],
      [
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-2',
          batchNumber: 'LOT-B',
          movementType: InventoryMovementType.ENTRY_PURCHASE,
          quantity: 5,
          unitCost: 6,
          unitCostBs: 360,
          totalCostBs: 1800,
        },
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batchNumber: 'LOT-A',
          movementType: InventoryMovementType.EXIT_DISPENSATION,
          quantity: 4,
          unitCost: 5,
          unitCostBs: 300,
          totalCostBs: 1200,
        },
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-old',
          batchNumber: 'LOT-OLD',
          movementType: InventoryMovementType.EXIT_EVENTUALITY,
          quantity: 2,
          unitCost: 4,
          unitCostBs: 250,
          totalCostBs: 500,
        },
      ],
      'wh-1',
    );

    const layerA = result.get(buildSnapshotKey('wh-1', 'var-1', 'LOT-A', 300));
    expect(layerA).toMatchObject({
      warehouseId: 'wh-1',
      variantId: 'var-1',
      batchNumber: 'LOT-A',
      layerUnitCostBs: 300,
      stock: 6,
      valueBs: 1800,
    });

    const layerB = result.get(buildSnapshotKey('wh-1', 'var-1', 'LOT-B', 360));
    expect(layerB).toMatchObject({
      warehouseId: 'wh-1',
      variantId: 'var-1',
      batchNumber: 'LOT-B',
      layerUnitCostBs: 360,
      stock: 5,
      valueBs: 1800,
    });

    const layerOld = result.get(buildSnapshotKey('wh-1', 'var-1', 'LOT-OLD', 250));
    expect(layerOld?.stock).toBe(0);
    expect(layerOld?.valueBs).toBe(0);
  });
});
