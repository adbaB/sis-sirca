import { Test, TestingModule } from '@nestjs/testing';
import { Response } from 'express';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { EventualityAccountStatementService } from '../services/eventuality-account-statement.service';
import { EventualityReportsController } from './eventuality-reports.controller';

describe('EventualityReportsController', () => {
  let controller: EventualityReportsController;
  let statementService: EventualityAccountStatementService;

  const mockResponse = () => {
    const res: Partial<Response> = {};
    res.set = vi.fn().mockReturnValue(res);
    res.end = vi.fn().mockReturnValue(res);
    return res as Response;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityReportsController],
      providers: [
        {
          provide: EventualityAccountStatementService,
          useValue: {
            generateGeneralExcel: vi.fn().mockResolvedValue(Buffer.from('gen-xlsx')),
            generateGeneralPdf: vi.fn().mockResolvedValue(Buffer.from('gen-pdf')),
            generateDetailedExcel: vi.fn().mockResolvedValue(Buffer.from('det-xlsx')),
            generateDetailedPdf: vi.fn().mockResolvedValue(Buffer.from('det-pdf')),
          },
        },
      ],
    }).compile();

    controller = module.get(EventualityReportsController);
    statementService = module.get(EventualityAccountStatementService);
  });

  it('requires read:reports or read:eventualities permission on all 4 endpoints', () => {
    const methods = [
      'downloadGeneralExcel',
      'downloadGeneralPdf',
      'downloadDetailedExcel',
      'downloadDetailedPdf',
    ] as const;

    for (const method of methods) {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        EventualityReportsController.prototype[method],
      );
      expect(perms).toEqual(['read:reports', 'read:eventualities']);
    }
  });

  it('downloads general Excel with attachment header', async () => {
    const res = mockResponse();
    await controller.downloadGeneralExcel(
      { contractId: '11111111-1111-4111-8111-111111111111' },
      res,
    );

    expect(statementService.generateGeneralExcel).toHaveBeenCalled();
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':
          'attachment; filename="estado-cuenta-eventualidades-general-contrato.xlsx"',
      }),
    );
    expect(res.end).toHaveBeenCalledWith(Buffer.from('gen-xlsx'));
  });

  it('downloads general PDF with attachment header', async () => {
    const res = mockResponse();
    await controller.downloadGeneralPdf({ startDate: '2026-01-01', endDate: '2026-01-31' }, res);

    expect(statementService.generateGeneralPdf).toHaveBeenCalled();
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="estado-cuenta-eventualidades-general-2026-01-01-a-2026-01-31.pdf"',
      }),
    );
  });

  it('downloads detailed Excel with attachment header', async () => {
    const res = mockResponse();
    await controller.downloadDetailedExcel(
      { contractPersonId: '22222222-2222-4222-8222-222222222222' },
      res,
    );

    expect(statementService.generateDetailedExcel).toHaveBeenCalled();
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Disposition':
          'attachment; filename="estado-cuenta-eventualidades-detallado-afiliado.xlsx"',
      }),
    );
  });

  it('downloads detailed PDF with attachment header', async () => {
    const res = mockResponse();
    await controller.downloadDetailedPdf({ personId: '33333333-3333-4333-8333-333333333333' }, res);

    expect(statementService.generateDetailedPdf).toHaveBeenCalled();
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="estado-cuenta-eventualidades-detallado-persona.pdf"',
      }),
    );
  });
});
