import { Body, Controller, Get, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { RegisterBatchEntryDto, RegisterStockExitDto } from '../dto/inventory-stock.dto';
import { InventoryStockService } from '../services/inventory-stock.service';

@Controller('inventory')
export class InventoryStockController {
  constructor(private readonly stockService: InventoryStockService) {}

  @Get('batches')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findBatches(@Query('variantId', new ParseUUIDPipe({ optional: true })) variantId?: string) {
    return this.stockService.findBatches(variantId);
  }

  @Post('batches/entry')
  @RequirePermissions('manage:inventory-stock', 'create:inventory', 'create:plans')
  registerBatchEntry(@Body() dto: RegisterBatchEntryDto, @CurrentUser() user?: JwtPayload) {
    return this.stockService.registerBatchEntry(dto, user?.userId);
  }

  @Post('stock/exit')
  @RequirePermissions('manage:inventory-stock', 'update:inventory', 'update:plans')
  registerStockExit(@Body() dto: RegisterStockExitDto, @CurrentUser() user?: JwtPayload) {
    return this.stockService.registerStockExit(dto, user?.userId);
  }

  @Get('movements')
  @RequirePermissions('read:inventory', 'read:plans')
  findMovements(@Query('variantId', new ParseUUIDPipe({ optional: true })) variantId?: string) {
    return this.stockService.findMovements(variantId);
  }
}
