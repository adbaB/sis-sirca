import { InventoryBatchStatus } from '../../inventory/entities/inventory-batch.entity';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import {
  buildConsolidatedStockAndAlerts,
  buildKardexReportRows,
  classifyBatchAlert,
  classifyStockAlert,
  ConsolidatedBatchInput,
  ConsolidatedVariantInput,
  KardexMovementInput,
} from './inventory-consolidated-report.helper';

describe('inventory-consolidated-report.helper', () => {
  describe('classifyStockAlert', () => {
    it('classifies OUT_OF_STOCK, LOW_STOCK, and OK accurately', () => {
      expect(classifyStockAlert(0, 10)).toBe('OUT_OF_STOCK');
      expect(classifyStockAlert(-1, 5)).toBe('OUT_OF_STOCK');
      expect(classifyStockAlert(5, 5)).toBe('LOW_STOCK');
      expect(classifyStockAlert(3, 10)).toBe('LOW_STOCK');
      expect(classifyStockAlert(11, 10)).toBe('OK');
    });
  });

  describe('classifyBatchAlert', () => {
    it('classifies EXPIRED, QUARANTINE, EXPIRING_SOON, VALID, and NO_EXPIRY with exact daysToExpire', () => {
      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.ACTIVE, expirationDate: '2026-11-20' },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'EXPIRED', daysToExpire: -6 });

      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.EXPIRED, expirationDate: '2026-12-10' },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'EXPIRED', daysToExpire: 14 });

      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.QUARANTINE, expirationDate: '2027-03-01' },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'QUARANTINE', daysToExpire: 95 });

      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.ACTIVE, expirationDate: '2026-12-10' },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'EXPIRING_SOON', daysToExpire: 14 });

      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.ACTIVE, expirationDate: '2027-02-01' },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'VALID', daysToExpire: 67 });

      expect(
        classifyBatchAlert(
          { status: InventoryBatchStatus.ACTIVE, expirationDate: null },
          '2026-11-26',
          30,
        ),
      ).toEqual({ level: 'NO_EXPIRY', daysToExpire: null });
    });
  });

  describe('buildConsolidatedStockAndAlerts', () => {
    const variants: ConsolidatedVariantInput[] = [
      {
        id: 'var-1',
        sku: 'MED-001-500',
        productCode: 'MED-001',
        productName: 'Acetaminofen',
        productType: InventoryProductType.MEDICAMENTO,
        categoryName: 'Analgesicos',
        presentationLabel: '500 mg · Tableta',
        unitOfMeasure: 'TABLETA',
        storageLocation: 'Estante A1',
        currentStock: 0,
        minStock: 20,
        unitCost: 0.5,
      },
      {
        id: 'var-2',
        sku: 'MAT-002-U',
        productCode: 'MAT-002',
        productName: 'Jeringa 5ml',
        productType: InventoryProductType.MATERIAL_MEDICO,
        categoryName: 'Descartables',
        presentationLabel: '5 ml',
        unitOfMeasure: 'UNIDAD',
        storageLocation: 'Estante B2',
        currentStock: 10,
        minStock: 15,
        unitCost: 1.25,
      },
      {
        id: 'var-3',
        sku: 'MED-003-100',
        productCode: 'MED-003',
        productName: 'Amoxicilina',
        productType: InventoryProductType.MEDICAMENTO,
        categoryName: 'Antibioticos',
        presentationLabel: '500 mg',
        unitOfMeasure: 'CAPSULA',
        storageLocation: 'Estante A3',
        currentStock: 100,
        minStock: 20,
        unitCost: 0.8,
      },
    ];

    const batches: ConsolidatedBatchInput[] = [
      {
        id: 'b-exp',
        variantId: 'var-3',
        batchNumber: 'L-001',
        commercialBrand: 'Genfar',
        expirationDate: '2026-11-20',
        availableQuantity: 10,
        unitCost: 0.8,
        status: InventoryBatchStatus.ACTIVE,
      },
      {
        id: 'b-quar',
        variantId: 'var-2',
        batchNumber: 'L-002',
        commercialBrand: 'BD',
        expirationDate: '2027-05-01',
        availableQuantity: 5,
        unitCost: 1.25,
        status: InventoryBatchStatus.QUARANTINE,
      },
      {
        id: 'b-soon',
        variantId: 'var-3',
        batchNumber: 'L-003',
        commercialBrand: 'Calox',
        expirationDate: '2026-12-05',
        availableQuantity: 90,
        unitCost: 0.8,
        status: InventoryBatchStatus.ACTIVE,
      },
    ];

    it('calculates total valuation and orders stock & batch alerts by severity and urgency', () => {
      const result = buildConsolidatedStockAndAlerts(variants, batches, '2026-11-26', {
        expirationWindowDays: 30,
      });

      // Valuation: var-1 (0) + var-2 (12.5) + var-3 (80) = 92.5
      expect(result.summary.totalValuationUsd).toBe(92.5);
      expect(result.summary.totalVariants).toBe(3);
      expect(result.stockAlerts).toHaveLength(2);
      expect(result.stockAlerts[0].severity).toBe('OUT_OF_STOCK');
      expect(result.stockAlerts[1].severity).toBe('LOW_STOCK');

      expect(result.batchAlerts.map((b) => b.alertLevel)).toEqual([
        'EXPIRED',
        'QUARANTINE',
        'EXPIRING_SOON',
      ]);
      expect(result.batchAlerts[2].daysToExpire).toBe(9);
    });
  });

  describe('buildKardexReportRows', () => {
    it('exhaustively classifies all 13 InventoryMovementType values including TRANSFER_IN and TRANSFER_OUT', () => {
      const allTypes = Object.values(InventoryMovementType);
      expect(allTypes).toHaveLength(13);

      const movements: KardexMovementInput[] = allTypes.map((movementType, idx) => ({
        id: `mov-${idx}`,
        movementType,
        warehouseName: 'Almacén Principal',
        sku: 'SKU-1',
        productName: 'Producto Test',
        batchNumber: 'L-1',
        quantity: 10,
        stockBefore: 20,
        stockAfter: 30,
        unitCost: 2,
        reasonOrNotes: `Note ${movementType}`,
        createdAt: new Date(`2026-11-26T1${idx % 10}:00:00Z`),
      }));

      const result = buildKardexReportRows(movements);

      expect(result.rows).toHaveLength(13);
      // 6 ENTRADA types * 10 = 60; 7 SALIDA types * 10 = 70
      expect(result.summary.totalEntriesQty).toBe(60);
      expect(result.summary.totalExitsQty).toBe(70);
      expect(result.summary.totalReturnsQty).toBe(10);
      expect(result.summary.totalAdjustmentsInQty).toBe(10);
      expect(result.summary.totalAdjustmentsOutQty).toBe(10);
      expect(result.summary.totalQuarantineInQty).toBe(10);
      expect(result.summary.totalQuarantineOutQty).toBe(10);
      expect(result.summary.totalEntriesCost).toBe(120);
      expect(result.summary.totalExitsCost).toBe(140);

      const byType = new Map(result.rows.map((r) => [r.movementType, r]));
      expect(byType.get(InventoryMovementType.ENTRY_RETURN)?.direction).toBe('ENTRADA');
      expect(byType.get(InventoryMovementType.TRANSFER_IN)?.direction).toBe('ENTRADA');
      expect(byType.get(InventoryMovementType.TRANSFER_OUT)?.direction).toBe('SALIDA');
      expect(byType.get(InventoryMovementType.QUARANTINE_OUT)?.direction).toBe('ENTRADA');
      expect(byType.get(InventoryMovementType.QUARANTINE_IN)?.direction).toBe('SALIDA');
    });
  });
});
