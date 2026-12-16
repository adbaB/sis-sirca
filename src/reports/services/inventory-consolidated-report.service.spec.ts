import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import {
  InventoryBatch,
  InventoryBatchStatus,
} from '../../inventory/entities/inventory-batch.entity';
import {
  InventoryMovement,
  InventoryMovementType,
} from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryWarehouse } from '../../inventory/entities/inventory-warehouse.entity';
import { PdfService } from '../../pdf/services/pdf.service';
import { InventoryConsolidatedReportService } from './inventory-consolidated-report.service';

describe('InventoryConsolidatedReportService', () => {
  let service: InventoryConsolidatedReportService;
  let pdfService: PdfService;

  const mockVariant = {
    id: 'var-1',
    sku: 'MED-001-500',
    presentation: 'Tableta',
    concentration: '500 mg',
    sizeOrGauge: null,
    unitOfMeasure: 'TABLETA',
    storageLocation: 'Anaquel A1',
    currentStock: 8,
    minStock: 20,
    unitCost: 1.5,
    product: {
      code: 'MED-001',
      name: 'Ibuprofeno',
      productType: InventoryProductType.MEDICAMENTO,
      category: { name: 'Analgesicos' },
    },
  } as unknown as InventoryProductVariant;

  const mockBatch = {
    id: 'batch-1',
    variantId: 'var-1',
    batchNumber: 'L-2026-01',
    commercialBrand: 'Calox',
    expirationDate: '2026-11-01',
    availableQuantity: 8,
    unitCost: 1.5,
    status: InventoryBatchStatus.EXPIRED,
  } as unknown as InventoryBatch;

  const mockMovement = {
    id: 'mov-1',
    movementType: InventoryMovementType.ENTRY_RETURN,
    quantity: 4,
    stockBefore: 4,
    stockAfter: 8,
    unitCost: 1.5,
    reasonOrNotes: 'Reverso por anulacion',
    createdAt: new Date('2026-11-15T14:00:00Z'),
    variant: mockVariant,
    batch: mockBatch,
  } as unknown as InventoryMovement;

  const makeQb = <T>(items: T[]) => ({
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue(items),
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryConsolidatedReportService,
        {
          provide: getRepositoryToken(InventoryProductVariant),
          useValue: { createQueryBuilder: vi.fn(() => makeQb([mockVariant])) },
        },
        {
          provide: getRepositoryToken(InventoryBatch),
          useValue: { createQueryBuilder: vi.fn(() => makeQb([mockBatch])) },
        },
        {
          provide: getRepositoryToken(InventoryMovement),
          useValue: { createQueryBuilder: vi.fn(() => makeQb([mockMovement])) },
        },
        {
          provide: getRepositoryToken(InventoryWarehouse),
          useValue: {
            findOne: vi.fn().mockResolvedValue({
              id: 'wh-1',
              code: 'ALM-PRINCIPAL',
              name: 'Almacén Principal',
            }),
          },
        },
        {
          provide: PdfService,
          useValue: { generatePdf: vi.fn().mockResolvedValue(Buffer.from('pdf-inv')) },
        },
      ],
    }).compile();

    service = module.get(InventoryConsolidatedReportService);
    pdfService = module.get(PdfService);
  });

  it('throws BadRequestException when startDate > endDate', async () => {
    await expect(
      service.buildReportData({ startDate: '2026-11-20', endDate: '2026-11-01' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('generates valid ExcelJS workbook with Stock Actual, Alertas, and Kardex de Movimientos sheets', async () => {
    const buffer = await service.generateExcel({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.getWorksheet('Stock Actual')).toBeDefined();
    expect(wb.getWorksheet('Alertas')).toBeDefined();
    expect(wb.getWorksheet('Kardex de Movimientos')).toBeDefined();
  });

  it('calls PdfService with inventory-consolidated template and landscape: true', async () => {
    const buf = await service.generatePdf({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });

    expect(buf).toBeInstanceOf(Buffer);
    expect(pdfService.generatePdf).toHaveBeenCalledWith(
      'inventory-consolidated',
      expect.objectContaining({
        hasStockRows: true,
        hasStockAlerts: true,
        hasBatchAlerts: true,
        hasKardexRows: true,
      }),
      { landscape: true },
    );
  });

  it('filters report data by warehouseId and reflects warehouse stock and label', async () => {
    const data = await service.buildReportData({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      warehouseId: 'wh-1',
    });

    expect(data.filtersSummary).toContain('Almacén: Almacén Principal');
    expect(data.stockRows[0].currentStock).toBe(0); // mockBatch is EXPIRED, not ACTIVE
  });
});
