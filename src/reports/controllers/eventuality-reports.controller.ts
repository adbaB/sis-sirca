import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { RequirePermissions } from '../../auth/decorators';
import { EventualityStatementQueryDto } from '../dto/eventuality-statement-query.dto';
import { EventualityAccountStatementService } from '../services/eventuality-account-statement.service';

const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_MIME = 'application/pdf';

@Controller('reports')
export class EventualityReportsController {
  constructor(private readonly statementService: EventualityAccountStatementService) {}

  private resolveScopeSlug(query: EventualityStatementQueryDto): string {
    if (query.contractPersonId) return 'afiliado';
    if (query.contractId) return 'contrato';
    if (query.personId) return 'persona';
    if (query.startDate && query.endDate) return `${query.startDate}-a-${query.endDate}`;
    return 'consolidado';
  }

  private sendFile(res: Response, buffer: Buffer, contentType: string, filename: string): void {
    res.set({
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Get('eventuality-statement/general/excel')
  @RequirePermissions('read:reports', 'read:eventualities')
  async downloadGeneralExcel(
    @Query() query: EventualityStatementQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.statementService.generateGeneralExcel(query);
    const scope = this.resolveScopeSlug(query);
    this.sendFile(res, buffer, EXCEL_MIME, `estado-cuenta-eventualidades-general-${scope}.xlsx`);
  }

  @Get('eventuality-statement/general/pdf')
  @RequirePermissions('read:reports', 'read:eventualities')
  async downloadGeneralPdf(
    @Query() query: EventualityStatementQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.statementService.generateGeneralPdf(query);
    const scope = this.resolveScopeSlug(query);
    this.sendFile(res, buffer, PDF_MIME, `estado-cuenta-eventualidades-general-${scope}.pdf`);
  }

  @Get('eventuality-statement/detailed/excel')
  @RequirePermissions('read:reports', 'read:eventualities')
  async downloadDetailedExcel(
    @Query() query: EventualityStatementQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.statementService.generateDetailedExcel(query);
    const scope = this.resolveScopeSlug(query);
    this.sendFile(res, buffer, EXCEL_MIME, `estado-cuenta-eventualidades-detallado-${scope}.xlsx`);
  }

  @Get('eventuality-statement/detailed/pdf')
  @RequirePermissions('read:reports', 'read:eventualities')
  async downloadDetailedPdf(
    @Query() query: EventualityStatementQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.statementService.generateDetailedPdf(query);
    const scope = this.resolveScopeSlug(query);
    this.sendFile(res, buffer, PDF_MIME, `estado-cuenta-eventualidades-detallado-${scope}.pdf`);
  }
}
