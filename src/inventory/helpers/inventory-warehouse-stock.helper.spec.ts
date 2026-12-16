import { describe, expect, it } from 'vitest';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import {
  computeVariantStockForWarehouses,
  computeVariantStockInWarehouse,
  computeWarehouseStockBreakdown,
  filterAndComputeWarehouseKpis,
} from './inventory-warehouse-stock.helper';

const wh1 = {
  id: 'wh-1',
  code: 'ALM-PRINCIPAL',
  name: 'Almacén Principal',
  isDefault: true,
  allowsDispatch: true,
  allowsTreatmentApplication: false,
  isActive: true,
};

const wh2 = {
  id: 'wh-2',
  code: 'ALM-ENFERMERIA',
  name: 'Almacén de Enfermería',
  isDefault: false,
  allowsDispatch: false,
  allowsTreatmentApplication: true,
  isActive: true,
};

const batches = [
  {
    id: 'b-1',
    variantId: 'v-1',
    warehouseId: 'wh-1',
    availableQuantity: 10,
    status: InventoryBatchStatus.ACTIVE,
    expirationDate: '2027-05-01',
  },
  {
    id: 'b-2',
    variantId: 'v-1',
    warehouseId: 'wh-2',
    availableQuantity: 4.5,
    status: InventoryBatchStatus.ACTIVE,
    expirationDate: '2027-06-01',
  },
  {
    id: 'b-3',
    variantId: 'v-1',
    warehouseId: 'wh-2',
    availableQuantity: 3,
    status: InventoryBatchStatus.EXPIRED,
    expirationDate: '2025-01-01',
  },
];

describe('inventory-warehouse-stock.helper', () => {
  it('computes variant stock inside a single warehouse counting only ACTIVE batches', () => {
    expect(computeVariantStockInWarehouse(batches, 'wh-1')).toBe(10);
    expect(computeVariantStockInWarehouse(batches, 'wh-2')).toBe(4.5);
    expect(computeVariantStockInWarehouse(batches, 'wh-none')).toBe(0);
  });

  it('computes variant stock across a subset of allowed warehouses', () => {
    expect(computeVariantStockForWarehouses(batches, new Set(['wh-1', 'wh-2']))).toBe(14.5);
    expect(computeVariantStockForWarehouses(batches, new Set(['wh-2']))).toBe(4.5);
  });

  it('builds sorted warehouse stock breakdown including zero-stock active warehouses', () => {
    const breakdown = computeWarehouseStockBreakdown(batches, [wh2, wh1]);
    expect(breakdown).toHaveLength(2);
    expect(breakdown[0]).toMatchObject({
      warehouseId: 'wh-1',
      warehouseCode: 'ALM-PRINCIPAL',
      stock: 10,
      isDefault: true,
    });
    expect(breakdown[1]).toMatchObject({
      warehouseId: 'wh-2',
      warehouseCode: 'ALM-ENFERMERIA',
      stock: 4.5,
      allowsTreatmentApplication: true,
    });
  });

  it('computes KPIs filtered by warehouseId vs global', () => {
    const variants = [
      {
        id: 'v-1',
        currentStock: 14.5,
        minStock: 5,
        isActive: true,
        product: { id: 'p-1', productType: InventoryProductType.MEDICAMENTO },
        batches: batches.slice(0, 2),
      },
      {
        id: 'v-2',
        currentStock: 2,
        minStock: 5,
        isActive: true,
        product: { id: 'p-2', productType: InventoryProductType.MATERIAL_MEDICO },
        batches: [
          {
            id: 'b-4',
            variantId: 'v-2',
            warehouseId: 'wh-1',
            availableQuantity: 2,
            status: InventoryBatchStatus.ACTIVE,
            expirationDate: '2027-07-01',
          },
        ],
      },
    ];

    const wh2Kpis = filterAndComputeWarehouseKpis(variants, batches, 'wh-2');
    expect(wh2Kpis.lowStockCount).toBe(1); // v-1 has 4.5 <= minStock 5 in wh-2
    expect(wh2Kpis.outOfStockCount).toBe(1); // v-2 has 0 in wh-2
    expect(wh2Kpis.expiredBatchesCount).toBe(1); // b-3 is EXPIRED with qty 3 in wh-2

    const globalKpis = filterAndComputeWarehouseKpis(variants, batches);
    expect(globalKpis.lowStockCount).toBe(1); // v-2 has 2 <= 5
    expect(globalKpis.outOfStockCount).toBe(0);
  });
});
