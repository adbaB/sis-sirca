import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EventualityPdfController } from './eventuality-pdf.controller';
import { EventualityPdfService } from '../services/eventuality-pdf.service';

describe('EventualityPdfController', () => {
  let controller: EventualityPdfController;
  let pdfService: {
    generateVoucherPdf: ReturnType<typeof vi.fn>;
    generateMedicalReportPdf: ReturnType<typeof vi.fn>;
    generatePrescriptionPdf: ReturnType<typeof vi.fn>;
    generateServiceOrdersPdf: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    pdfService = {
      generateVoucherPdf: vi.fn(),
      generateMedicalReportPdf: vi.fn(),
      generatePrescriptionPdf: vi.fn(),
      generateServiceOrdersPdf: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityPdfController],
      providers: [{ provide: EventualityPdfService, useValue: pdfService }],
    }).compile();

    controller = module.get<EventualityPdfController>(EventualityPdfController);
  });

  it('streams voucher PDF buffer with inline disposition and headers', async () => {
    const mockBuffer = Buffer.from('%PDF-1.4 test');
    pdfService.generateVoucherPdf.mockResolvedValueOnce({
      pdfBuffer: mockBuffer,
      filename: 'comprobante-eventualidad-20261015001.pdf',
    });

    const res = { set: vi.fn(), end: vi.fn() } as unknown as Response;
    await controller.downloadVoucherPdf('11111111-1111-4111-8111-111111111111', res);

    expect(pdfService.generateVoucherPdf).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(res.set).toHaveBeenCalledWith({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="comprobante-eventualidad-20261015001.pdf"',
      'Content-Length': mockBuffer.length,
    });
    expect(res.end).toHaveBeenCalledWith(mockBuffer);
  });
});
