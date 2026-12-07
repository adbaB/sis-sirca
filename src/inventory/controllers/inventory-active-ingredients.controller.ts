import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { CreateActiveIngredientDto } from '../dto/active-ingredient.dto';
import { InventoryActiveIngredientsService } from '../services/inventory-active-ingredients.service';

@Controller('inventory/active-ingredients')
export class InventoryActiveIngredientsController {
  constructor(private readonly activeIngredientsService: InventoryActiveIngredientsService) {}

  @Get()
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findAll(@Query('search') search?: string) {
    return this.activeIngredientsService.findAll(search);
  }

  @Post()
  @RequirePermissions('create:inventory', 'create:plans')
  create(@Body() dto: CreateActiveIngredientDto) {
    return this.activeIngredientsService.create(dto);
  }
}
