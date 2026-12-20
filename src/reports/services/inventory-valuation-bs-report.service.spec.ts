import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryValuationBsReportService } from './inventory-valuation-bs-report.service';

describe('InventoryValuationBsReportService', () => {
  let service: InventoryValuationBsReportService;
  let variantRepo: { createQueryBuilder: ReturnType<typeof vi.fn> };
  let movementRepo: { createQueryBuilder: ReturnType<typeof vi.fn> };
  let warehouseRepo: { findOne: ReturnType<typeof vi.fn> };
  let snapshotService: {
    ensureSnapshotsUpToMonth: ReturnType<typeof vi.fn>;
    getSnapshotRowsForMonth: ReturnType<typeof vi.fn>;
  };
  let pdfService: { generatePdf: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    variantRepo = {
      createQueryBuilder: vi.fn().mockReturnValue({
        innerJoinAndSelect: vi.fn().mockReturnThis(),
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([
          {
            id: 'var-1',
            sku: 'AMOX-500',
            alternativeCode: '080500',
            unitOfMeasure: 'CAPSULA',
            unitCost: 1,
            unitCostBs: 60,
            product: {
              name: 'Amoxicilina 500mg',
              productType: InventoryProductType.MEDICAMENTO,
              category: { name: 'Antibióticos' },
            },
          },
        ]),
      }),
    };
    movementRepo = {
      createQueryBuilder: vi.fn().mockReturnValue({
        innerJoinAndSelect: vi.fn().mockReturnThis(),
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([
          {
            id: 'mov-1',
            warehouseId: 'wh-1',
            warehouse: { name: 'Almacén Principal' },
            variantId: 'var-1',
            batch: { batchNumber: 'LOT-1' },
            movementType: InventoryMovementType.ENTRY_PURCHASE,
            quantity: 10,
            unitCost: 1,
            unitCostBs: 60,
            totalCostBs: 600,
            exchangeRate: 60,
            reasonOrNotes: 'Ingreso',
            createdAt: new Date('2026-12-05T15:00:00Z'),
          },
        ]),
      }),
    };
    warehouseRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'wh-1',
        code: 'ALM-PRINCIPAL',
        name: 'Almacén Principal',
      }),
    };
    snapshotService = {
      ensureSnapshotsUpToMonth: vi.fn().mockResolvedValue([]),
      getSnapshotRowsForMonth: vi.fn().mockResolvedValue([
        {
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batchNumber: 'LOT-1',
          layerUnitCostBs: 60,
          closingStock: 5,
          closingValueUsd: 5,
          closingValueBs: 300,
          closingUnitCostBs: 60,
        },
      ]),
    };
    pdfService = { generatePdf: vi.fn().mockResolvedValue(Buffer.from('pdf-bytes')) };

    service = new InventoryValuationBsReportService(
      variantRepo as unknown as ConstructorParameters<typeof InventoryValuationBsReportService>[0],
      movementRepo as unknown as ConstructorParameters<typeof InventoryValuationBsReportService>[1],
      warehouseRepo as unknown as ConstructorParameters<
        typeof InventoryValuationBsReportService
      >[2],
      snapshotService as unknown as ConstructorParameters<
        typeof InventoryValuationBsReportService
      >[3],
      pdfService as unknown as ConstructorParameters<typeof InventoryValuationBsReportService>[4],
    );
  });

  it('throws BadRequestException when startDate > endDate', async () => {
    await expect(
      service.buildReportData({ startDate: '2026-12-15', endDate: '2026-12-01' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('builds Art. 177 valuation report data and generates Excel and PDF buffers', async () => {
    const data = await service.buildReportData({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      warehouseId: 'wh-1',
    });

    expect(snapshotService.ensureSnapshotsUpToMonth).toHaveBeenCalledWith('2026-11');
    expect(data.fiscalHeader.companyName).toBe('SALUD INTEGRAL EL ROSARIO, C.A.');
    expect(data.headerPeriodLabel).toBe('Mes: DICIEMBRE 2026');
    expect(data.warehouseLabel).toBe('Almacén Principal');
    expect(data.rows[0]).toMatchObject({
      code: '080500',
      batchNumber: 'LOT-1',
      openingStock: 5,
      openingValueBs: 300,
      entriesQty: 10,
      entriesValueBs: 600,
      closingStock: 15,
      closingValueBs: 900,
    });

    const excelBuf = await service.generateExcel({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      warehouseId: 'wh-1',
    });
    expect(excelBuf.length).toBeGreaterThan(0);

    const pdfBuf = await service.generatePdf({
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      warehouseId: 'wh-1',
    });
    expect(pdfBuf.toString()).toBe('pdf-bytes');
  });
});
