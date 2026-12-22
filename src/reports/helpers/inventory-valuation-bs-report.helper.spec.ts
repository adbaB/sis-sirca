import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { buildInventoryValuationBsReport } from './inventory-valuation-bs-report.helper';

describe('inventory-valuation-bs-report.helper (Art. 177 ISLR cost layers)', () => {
  const variantWithAltCode = {
    id: 'var-1',
    sku: 'PARA-500',
    alternativeCode: '080106',
    productName: 'Paracetamol 500mg',
    productType: InventoryProductType.MEDICAMENTO,
    categoryName: 'Analgésicos',
    presentationLabel: '500mg · Tableta',
    unitOfMeasure: 'TABLETA',
    unitCostUsd: 0.5,
    unitCostBs: 30,
  };

  const variantSkuFallback = {
    id: 'var-2',
    sku: 'GASA-EST',
    alternativeCode: null,
    productName: 'Gasa Estéril',
    productType: InventoryProductType.MATERIAL_MEDICO,
    categoryName: 'Material Médico',
    presentationLabel: '-',
    unitOfMeasure: 'UNIDAD',
    unitCostUsd: 0.25,
    unitCostBs: 15,
  };

  it('produces separate rows per batch cost layer, prefers alternativeCode, and puts carried-over rows before new entries', () => {
    const result = buildInventoryValuationBsReport({
      variants: [variantWithAltCode, variantSkuFallback],
      openingSnapshots: [
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          layerUnitCostBs: 30,
          stock: 100,
          valueUsd: 50,
          valueBs: 3000,
          lastUnitCostBs: 30,
        },
      ],
      deltaMovements: [
        {
          id: 'm-delta-1',
          warehouseId: 'wh-1',
          warehouseName: 'Almacén Principal',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          movementType: InventoryMovementType.EXIT_DISPENSATION,
          quantity: 20,
          unitCost: 0.5,
          unitCostBs: 30,
          totalCostBs: 600,
          exchangeRate: 60,
          reasonOrNotes: 'Delta salida',
          createdAt: new Date('2026-12-03T14:00:00Z'),
        },
      ],
      periodMovements: [
        {
          id: 'm-per-1',
          warehouseId: 'wh-1',
          warehouseName: 'Almacén Principal',
          variantId: 'var-1',
          batchNumber: 'LOT-02',
          movementType: InventoryMovementType.ENTRY_PURCHASE,
          quantity: 50,
          unitCost: 0.6,
          unitCostBs: 36,
          totalCostBs: 1800,
          exchangeRate: 60,
          reasonOrNotes: 'Compra rango',
          createdAt: new Date('2026-12-10T14:00:00Z'),
        },
        {
          id: 'm-per-2',
          warehouseId: 'wh-1',
          warehouseName: 'Almacén Principal',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          movementType: InventoryMovementType.EXIT_EVENTUALITY,
          quantity: 30,
          unitCost: 0.5,
          unitCostBs: 30,
          totalCostBs: 900,
          exchangeRate: 60,
          reasonOrNotes: 'Salida rango',
          createdAt: new Date('2026-12-12T15:00:00Z'),
        },
        {
          id: 'm-per-3',
          warehouseId: 'wh-2',
          warehouseName: 'Almacén Principal',
          variantId: 'var-2',
          batchNumber: 'LOT-G1',
          movementType: InventoryMovementType.TRANSFER_IN,
          quantity: 12,
          unitCost: 0.25,
          unitCostBs: 15,
          totalCostBs: 180,
          exchangeRate: 60,
          reasonOrNotes: 'Recepción por traslado',
          createdAt: new Date('2026-12-13T15:00:00Z'),
        },
      ],
      scopedWarehouseId: 'wh-1',
    });

    expect(result.rows).toHaveLength(3);
    // Carried-over row first
    expect(result.rows[0]).toMatchObject({
      code: '080106',
      batchNumber: 'LOT-01',
      isNewEntryInPeriod: false,
      openingStock: 80,
      openingUnitCostBs: 30,
      openingValueBs: 2400,
      entriesQty: 0,
      exitsQty: 30,
      exitsUnitCostBs: 30,
      exitsValueBs: 900,
      selfConsumptionQty: 0,
      selfConsumptionValueBs: 0,
      closingStock: 50,
      closingValueBs: 1500,
    });
    // New entries afterwards
    expect(result.rows[1].isNewEntryInPeriod).toBe(true);
    expect(result.rows[2].isNewEntryInPeriod).toBe(true);

    const gasaRow = result.rows.find((r) => r.variantId === 'var-2')!;
    expect(gasaRow).toMatchObject({
      code: 'GASA-EST',
      entriesQty: 12,
      entriesUnitCostBs: 15,
      entriesValueBs: 180,
      closingStock: 12,
      closingValueBs: 180,
    });

    expect(result.summary.totalLayers).toBe(3);
    expect(result.summary.totalVariants).toBe(2);
    expect(result.summary.totalSelfConsumptionQty).toBe(0);
    expect(result.summary.totalSelfConsumptionValueBs).toBe(0);
    expect(result.summary.totalClosingValueBs).toBe(3480);
  });

  it('merges cost layers across warehouses and excludes internal transfers in Global mode', () => {
    const result = buildInventoryValuationBsReport({
      variants: [variantWithAltCode],
      openingSnapshots: [
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          layerUnitCostBs: 30,
          stock: 40,
          valueUsd: 20,
          valueBs: 1200,
          lastUnitCostBs: 30,
        },
        {
          warehouseId: 'wh-2',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          layerUnitCostBs: 30,
          stock: 10,
          valueUsd: 5,
          valueBs: 300,
          lastUnitCostBs: 30,
        },
      ],
      deltaMovements: [],
      periodMovements: [
        {
          id: 'm-trf-out',
          warehouseId: 'wh-1',
          warehouseName: 'Almacén Principal',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          movementType: InventoryMovementType.TRANSFER_OUT,
          quantity: 15,
          unitCost: 0.5,
          unitCostBs: 30,
          totalCostBs: 450,
          exchangeRate: 60,
          reasonOrNotes: 'Transfer out',
          createdAt: new Date('2026-12-11T15:00:00Z'),
        },
        {
          id: 'm-trf-in',
          warehouseId: 'wh-2',
          warehouseName: 'Almacén de Enfermería',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          movementType: InventoryMovementType.TRANSFER_IN,
          quantity: 15,
          unitCost: 0.5,
          unitCostBs: 30,
          totalCostBs: 450,
          exchangeRate: 60,
          reasonOrNotes: 'Transfer in',
          createdAt: new Date('2026-12-11T15:00:00Z'),
        },
        {
          id: 'm-nur-exit',
          warehouseId: 'wh-2',
          warehouseName: 'Almacén de Enfermería',
          variantId: 'var-1',
          batchNumber: 'LOT-01',
          movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
          quantity: 5,
          unitCost: 0.5,
          unitCostBs: 30,
          totalCostBs: 150,
          exchangeRate: 60,
          reasonOrNotes: 'Uso enfermería',
          createdAt: new Date('2026-12-12T15:00:00Z'),
        },
      ],
    });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      openingStock: 50,
      openingValueBs: 1500,
      entriesQty: 0,
      exitsQty: 5,
      exitsValueBs: 150,
      closingStock: 45,
      closingValueBs: 1350,
    });
    expect(result.movementDetails).toHaveLength(3);
  });
});
