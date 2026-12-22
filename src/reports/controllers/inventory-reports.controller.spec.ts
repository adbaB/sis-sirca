import { Test, TestingModule } from '@nestjs/testing';
import { Response } from 'express';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { InventoryConsolidatedReportService } from '../services/inventory-consolidated-report.service';
import { InventoryValuationBsReportService } from '../services/inventory-valuation-bs-report.service';
import { InventoryReportsController } from './inventory-reports.controller';

describe('InventoryReportsController', () => {
  let controller: InventoryReportsController;
  let inventoryReportService: InventoryConsolidatedReportService;
  let valuationBsService: InventoryValuationBsReportService;

  const mockResponse = () => {
    const res: Partial<Response> = {};
    res.set = vi.fn().mockReturnValue(res);
    res.end = vi.fn().mockReturnValue(res);
    return res as Response;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [InventoryReportsController],
      providers: [
        {
          provide: InventoryConsolidatedReportService,
          useValue: {
            generateExcel: vi.fn().mockResolvedValue(Buffer.from('inv-xlsx')),
            generatePdf: vi.fn().mockResolvedValue(Buffer.from('inv-pdf')),
          },
        },
        {
          provide: InventoryValuationBsReportService,
          useValue: {
            generateExcel: vi.fn().mockResolvedValue(Buffer.from('val-bs-xlsx')),
            generatePdf: vi.fn().mockResolvedValue(Buffer.from('val-bs-pdf')),
          },
        },
      ],
    }).compile();

    controller = module.get(InventoryReportsController);
    inventoryReportService = module.get(InventoryConsolidatedReportService);
    valuationBsService = module.get(InventoryValuationBsReportService);
  });

  it('requires read:reports or read:inventory permission on both endpoints', () => {
    for (const method of [
      'downloadConsolidatedExcel',
      'downloadConsolidatedPdf',
      'downloadValuationBsExcel',
      'downloadValuationBsPdf',
    ] as const) {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        InventoryReportsController.prototype[method],
      );
      expect(perms).toEqual(['read:reports', 'read:inventory']);
    }
  });

  it('downloads consolidated inventory Excel with expected headers', async () => {
    const res = mockResponse();
    await controller.downloadConsolidatedExcel(
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      res,
    );

    expect(inventoryReportService.generateExcel).toHaveBeenCalledWith({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':
          'attachment; filename="inventario-consolidado-2026-11-01-a-2026-11-30.xlsx"',
      }),
    );
    expect(res.end).toHaveBeenCalledWith(Buffer.from('inv-xlsx'));
  });

  it('downloads consolidated inventory PDF with expected headers', async () => {
    const res = mockResponse();
    await controller.downloadConsolidatedPdf(
      { startDate: '2026-11-01', endDate: '2026-11-30' },
      res,
    );

    expect(inventoryReportService.generatePdf).toHaveBeenCalledWith({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="inventario-consolidado-2026-11-01-a-2026-11-30.pdf"',
      }),
    );
    expect(res.end).toHaveBeenCalledWith(Buffer.from('inv-pdf'));
  });

  it('downloads Bolívares valuation Excel and PDF with expected headers', async () => {
    const resXlsx = mockResponse();
    await controller.downloadValuationBsExcel(
      { startDate: '2026-12-01', endDate: '2026-12-15' },
      resXlsx,
    );
    expect(valuationBsService.generateExcel).toHaveBeenCalledWith({
      startDate: '2026-12-01',
      endDate: '2026-12-15',
    });
    expect(resXlsx.end).toHaveBeenCalledWith(Buffer.from('val-bs-xlsx'));

    const resPdf = mockResponse();
    await controller.downloadValuationBsPdf(
      { startDate: '2026-12-01', endDate: '2026-12-15' },
      resPdf,
    );
    expect(valuationBsService.generatePdf).toHaveBeenCalledWith({
      startDate: '2026-12-01',
      endDate: '2026-12-15',
    });
    expect(resPdf.end).toHaveBeenCalledWith(Buffer.from('val-bs-pdf'));
  });
});
