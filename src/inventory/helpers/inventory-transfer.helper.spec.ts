import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import {
  buildTransferBatchClonePayload,
  summarizeTransferItems,
  validateTransferRequest,
} from './inventory-transfer.helper';

describe('inventory-transfer.helper', () => {
  describe('validateTransferRequest', () => {
    it('rejects when sourceWarehouseId equals destinationWarehouseId', () => {
      expect(() =>
        validateTransferRequest({
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-1',
          items: [{ variantId: 'v-1', quantity: 5 }],
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('rejects empty items or non-positive quantities', () => {
      expect(() =>
        validateTransferRequest({
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-2',
          items: [],
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        validateTransferRequest({
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-2',
          items: [{ variantId: 'v-1', quantity: 0 }],
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('rejects duplicate (variantId, sourceBatchId) lines in the same request', () => {
      expect(() =>
        validateTransferRequest({
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-2',
          items: [
            { variantId: 'v-1', sourceBatchId: 'b-1', quantity: 2 },
            { variantId: 'v-1', sourceBatchId: 'b-1', quantity: 3 },
          ],
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('buildTransferBatchClonePayload', () => {
    it('preserves batch metadata and sets destination warehouseId and quantities', () => {
      const payload = buildTransferBatchClonePayload(
        {
          variantId: 'v-1',
          batchNumber: 'LOT-001',
          commercialBrand: 'Pfizer',
          manufacturer: 'Lab A',
          expirationDate: '2027-08-30',
          unitCost: 3.75,
          supplierName: 'Droguería Central',
          invoiceReference: 'FAC-99',
        },
        'wh-2',
        12.5,
      );
      expect(payload).toEqual({
        variantId: 'v-1',
        warehouseId: 'wh-2',
        batchNumber: 'LOT-001',
        commercialBrand: 'Pfizer',
        manufacturer: 'Lab A',
        expirationDate: '2027-08-30',
        initialQuantity: 12.5,
        availableQuantity: 12.5,
        unitCost: 3.75,
        unitCostBs: 0,
        exchangeRate: null,
        supplierName: 'Droguería Central',
        invoiceReference: 'FAC-99',
        status: InventoryBatchStatus.ACTIVE,
      });
    });
  });

  describe('summarizeTransferItems', () => {
    it('sums total units and total cost accurately', () => {
      const summary = summarizeTransferItems([
        { quantity: 4, unitCost: 2.5 },
        { quantity: 2.5, unitCost: 10 },
      ]);
      expect(summary).toEqual({ totalUnits: 6.5, totalCost: 35, totalCostBs: 0 });
    });
  });
});
