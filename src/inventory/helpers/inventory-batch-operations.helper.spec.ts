import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import {
  applyBatchReloadMutation,
  computeBatchQuantityEditPlan,
} from './inventory-batch-operations.helper';

describe('inventory-batch-operations.helper', () => {
  it('adds incoming units to an existing batch and reactivates DEPLETED batches', () => {
    const existing = {
      id: 'b-1',
      batchNumber: 'L-001',
      status: InventoryBatchStatus.DEPLETED,
      initialQuantity: 10,
      availableQuantity: 0,
      unitCost: 2,
    } as InventoryBatch;

    const updated = applyBatchReloadMutation(
      existing,
      {
        variantId: 'v-1',
        batchNumber: 'L-001',
        supplierName: 'Droguería Sur',
      },
      { totalUnits: 5.5, unitsPerBox: 1, unitCost: 2.5 },
    );

    expect(updated.initialQuantity).toBe(15.5);
    expect(updated.availableQuantity).toBe(5.5);
    expect(updated.status).toBe(InventoryBatchStatus.ACTIVE);
    expect(updated.unitCost).toBe(2.5);
    expect(updated.supplierName).toBe('Droguería Sur');
  });

  it('rejects reloading an EXPIRED batch', () => {
    const expired = {
      batchNumber: 'L-OLD',
      status: InventoryBatchStatus.EXPIRED,
    } as InventoryBatch;

    expect(() =>
      applyBatchReloadMutation(
        expired,
        { variantId: 'v-1', batchNumber: 'L-OLD' },
        { totalUnits: 5, unitsPerBox: 1, unitCost: 1 },
      ),
    ).toThrow(InvalidDomainOperationException);
  });

  it('computes positive and negative batch quantity edit plans cleanly', () => {
    const incPlan = computeBatchQuantityEditPlan(
      {
        batchNumber: 'L-001',
        status: InventoryBatchStatus.DEPLETED,
        availableQuantity: 0,
        initialQuantity: 5,
      },
      3,
      8,
    );
    expect(incPlan).toEqual({
      changed: true,
      oldQty: 0,
      targetQty: 8,
      delta: 8,
      absDelta: 8,
      newVariantStock: 11,
      newInitialQuantity: 8,
      newStatus: InventoryBatchStatus.ACTIVE,
      movementType: InventoryMovementType.ENTRY_ADJUSTMENT,
    });

    const decPlan = computeBatchQuantityEditPlan(
      {
        batchNumber: 'L-001',
        status: InventoryBatchStatus.ACTIVE,
        availableQuantity: 4,
        initialQuantity: 10,
      },
      6,
      0,
    );
    expect(decPlan.delta).toBe(-4);
    expect(decPlan.absDelta).toBe(4);
    expect(decPlan.newVariantStock).toBe(2);
    expect(decPlan.newStatus).toBe(InventoryBatchStatus.DEPLETED);
    expect(decPlan.movementType).toBe(InventoryMovementType.EXIT_ADJUSTMENT);
  });
});
