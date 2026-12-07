import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CreateInventoryAdjustmentDto } from '../dto/create-inventory-adjustment.dto';
import { QueryInventoryAdjustmentsDto } from '../dto/query-inventory-adjustments.dto';
import { InventoryAdjustmentsService } from '../services/inventory-adjustments.service';
import { InventoryPdfService } from '../services/inventory-pdf.service';

@Controller('inventory')
export class InventoryAdjustmentsController {
  constructor(
    private readonly adjustmentsService: InventoryAdjustmentsService,
    private readonly inventoryPdfService: InventoryPdfService,
  ) {}

  @Get('adjustments')
  @RequirePermissions('read:inventory', 'manage:inventory-stock')
  findAll(@Query() query: QueryInventoryAdjustmentsDto) {
    return this.adjustmentsService.findAll(query);
  }

  @Get('adjustments/:id/pdf')
  @RequirePermissions('read:inventory', 'manage:inventory-stock')
  async downloadAdjustmentPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.inventoryPdfService.generateAdjustmentPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${result.filename}"`,
      'Content-Length': result.pdfBuffer.length,
    });
    res.end(result.pdfBuffer);
  }

  @Get('adjustments/:id')
  @RequirePermissions('read:inventory', 'manage:inventory-stock')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.adjustmentsService.findOne(id);
  }

  @Post('adjustments')
  @RequirePermissions('manage:inventory-stock')
  createAndApply(@Body() dto: CreateInventoryAdjustmentDto, @CurrentUser() user: JwtPayload) {
    return this.adjustmentsService.createAndApplyAdjustment(dto, user.userId);
  }
}
