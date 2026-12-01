import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { RequirePermissions } from '../../auth/decorators';
import { InventoryConsolidatedQueryDto } from '../dto/inventory-consolidated-query.dto';
import { InventoryConsolidatedReportService } from '../services/inventory-consolidated-report.service';

const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_MIME = 'application/pdf';

@Controller('reports')
export class InventoryReportsController {
  constructor(private readonly inventoryReportService: InventoryConsolidatedReportService) {}

  private sendFile(res: Response, buffer: Buffer, contentType: string, filename: string): void {
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Get('inventory/consolidated/excel')
  @RequirePermissions('read:reports', 'read:inventory')
  async downloadConsolidatedExcel(
    @Query() query: InventoryConsolidatedQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.inventoryReportService.generateExcel(query);
    const filename = `inventario-consolidado-${query.startDate}-a-${query.endDate}.xlsx`;
    this.sendFile(res, buffer, EXCEL_MIME, filename);
  }

  @Get('inventory/consolidated/pdf')
  @RequirePermissions('read:reports', 'read:inventory')
  async downloadConsolidatedPdf(
    @Query() query: InventoryConsolidatedQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.inventoryReportService.generatePdf(query);
    const filename = `inventario-consolidado-${query.startDate}-a-${query.endDate}.pdf`;
    this.sendFile(res, buffer, PDF_MIME, filename);
  }
}
