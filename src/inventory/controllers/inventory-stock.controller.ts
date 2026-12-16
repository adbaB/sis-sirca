import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { FindStaffDispensationsDto } from '../dto/find-staff-dispensations.dto';
import { RegisterBatchEntryDto, RegisterStockExitDto } from '../dto/inventory-stock.dto';
import { QueryAvailableVariantsDto } from '../dto/query-inventory.dto';
import { QueryInventoryMovementsDto } from '../dto/query-inventory-movements.dto';
import { UpdateBatchQuantityDto } from '../dto/update-batch-quantity.dto';
import { UpdateBatchStatusDto } from '../dto/update-batch-status.dto';
import { InventoryStockQueryService } from '../services/inventory-stock-query.service';
import { InventoryStockService } from '../services/inventory-stock.service';
import { StaffDispensationService } from '../services/staff-dispensation.service';

@Controller('inventory')
export class InventoryStockController {
  constructor(
    private readonly stockService: InventoryStockService,
    private readonly stockQueryService: InventoryStockQueryService,
    private readonly staffDispensationService: StaffDispensationService,
  ) {}

  @Get('batches')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findBatches(
    @Query('variantId', new ParseUUIDPipe({ optional: true })) variantId?: string,
    @Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string,
  ) {
    return this.stockQueryService.findBatches(variantId, warehouseId);
  }

  @Patch('batches/:id/status')
  @RequirePermissions('manage:inventory-stock', 'update:inventory')
  updateBatchStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBatchStatusDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.stockService.updateBatchStatus(id, dto, user?.userId);
  }

  @Patch('batches/:id/quantity')
  @RequirePermissions('manage:inventory-stock', 'update:inventory')
  updateBatchQuantity(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBatchQuantityDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.stockService.updateBatchQuantity(id, dto, user?.userId);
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
  findMovements(@Query() query: QueryInventoryMovementsDto) {
    return this.stockQueryService.findMovementsPaginated(query);
  }

  @Get('staff-dispensations')
  @RequirePermissions('read:inventory')
  findStaffDispensations(@Query() query: FindStaffDispensationsDto) {
    return this.staffDispensationService.findPaginated(query);
  }

  @Get('variants/available')
  @RequirePermissions(
    'read:inventory',
    'transfer:inventory',
    'read:plans',
    'attend:aps',
    'attend:consultations',
    'create:eventualities',
    'read:nursing',
    'apply:treatments',
  )
  findAvailableVariants(
    @Query() query: QueryAvailableVariantsDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.stockQueryService.findAvailableVariants(query, user);
  }
}
