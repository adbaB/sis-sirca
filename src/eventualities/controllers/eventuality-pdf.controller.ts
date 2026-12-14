import { Controller, Get, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RequirePermissions } from '../../auth/decorators';
import { EventualityPdfService } from '../services/eventuality-pdf.service';

@Controller('eventualities')
export class EventualityPdfController {
  constructor(private readonly eventualityPdfService: EventualityPdfService) {}

  @Get(':id/pdf')
  @RequirePermissions('read:eventualities', 'attend:aps', 'attend:consultations', 'audit:medical')
  async downloadVoucherPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.eventualityPdfService.generateVoucherPdf(id);
    this.streamPdf(res, result);
  }

  @Get(':id/medical-report/pdf')
  @RequirePermissions('read:eventualities', 'attend:aps', 'attend:consultations', 'audit:medical')
  async downloadMedicalReportPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
    @Query('interconsultationId', new ParseUUIDPipe({ optional: true }))
    interconsultationId?: string,
  ): Promise<void> {
    const result = await this.eventualityPdfService.generateMedicalReportPdf(
      id,
      interconsultationId,
    );
    this.streamPdf(res, result);
  }

  @Get(':id/prescription/pdf')
  @RequirePermissions('read:eventualities', 'attend:aps', 'attend:consultations', 'audit:medical')
  async downloadPrescriptionPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.eventualityPdfService.generatePrescriptionPdf(id);
    this.streamPdf(res, result);
  }

  @Get(':id/service-orders/pdf')
  @RequirePermissions('read:eventualities', 'attend:aps', 'attend:consultations', 'audit:medical')
  async downloadServiceOrdersPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.eventualityPdfService.generateServiceOrdersPdf(id);
    this.streamPdf(res, result);
  }

  private streamPdf(res: Response, payload: { pdfBuffer: Buffer; filename: string }): void {
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${payload.filename}"`,
      'Content-Length': payload.pdfBuffer.length,
    });
    res.end(payload.pdfBuffer);
  }
}
