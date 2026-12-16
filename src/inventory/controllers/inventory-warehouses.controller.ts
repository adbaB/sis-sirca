import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { CreateInventoryWarehouseDto } from '../dto/create-inventory-warehouse.dto';
import { QueryInventoryWarehousesDto } from '../dto/query-inventory-warehouses.dto';
import { UpdateInventoryWarehouseDto } from '../dto/update-inventory-warehouse.dto';
import { InventoryWarehousesService } from '../services/inventory-warehouses.service';

@Controller('inventory')
export class InventoryWarehousesController {
  constructor(private readonly warehousesService: InventoryWarehousesService) {}

  @Get('warehouses')
  @RequirePermissions(
    'read:inventory',
    'transfer:inventory',
    'manage:inventory-warehouses',
    'read:nursing',
    'apply:treatments',
    'attend:aps',
    'attend:consultations',
    'create:eventualities',
    'read:reports',
  )
  findAll(@Query() query: QueryInventoryWarehousesDto) {
    return this.warehousesService.findAll(query);
  }

  @Post('warehouses')
  @RequirePermissions('manage:inventory-warehouses')
  create(@Body() dto: CreateInventoryWarehouseDto) {
    return this.warehousesService.create(dto);
  }

  @Patch('warehouses/:id')
  @RequirePermissions('manage:inventory-warehouses')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInventoryWarehouseDto) {
    return this.warehousesService.update(id, dto);
  }

  @Delete('warehouses/:id')
  @RequirePermissions('manage:inventory-warehouses')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.warehousesService.remove(id);
  }
}
