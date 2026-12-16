import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CreateInventoryTransferDto } from '../dto/create-inventory-transfer.dto';
import { QueryInventoryTransfersDto } from '../dto/query-inventory-transfers.dto';
import { InventoryPdfService } from '../services/inventory-pdf.service';
import { InventoryTransfersService } from '../services/inventory-transfers.service';

@Controller('inventory')
export class InventoryTransfersController {
  constructor(
    private readonly transfersService: InventoryTransfersService,
    private readonly inventoryPdfService: InventoryPdfService,
  ) {}

  @Get('transfers')
  @RequirePermissions('read:inventory', 'transfer:inventory')
  findAll(@Query() query: QueryInventoryTransfersDto) {
    return this.transfersService.findAll(query);
  }

  @Get('transfers/:id/pdf')
  @RequirePermissions('read:inventory', 'transfer:inventory')
  async downloadTransferPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.inventoryPdfService.generateTransferPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${result.filename}"`,
      'Content-Length': result.pdfBuffer.length,
    });
    res.end(result.pdfBuffer);
  }

  @Get('transfers/:id')
  @RequirePermissions('read:inventory', 'transfer:inventory')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.transfersService.findOne(id);
  }

  @Post('transfers')
  @RequirePermissions('transfer:inventory')
  executeTransfer(@Body() dto: CreateInventoryTransferDto, @CurrentUser() user: JwtPayload) {
    return this.transfersService.executeTransfer(dto, user.userId);
  }
}
