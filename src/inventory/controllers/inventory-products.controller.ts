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
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import {
  CreateInventoryProductDto,
  CreateInventoryVariantInputDto,
} from '../dto/create-inventory-product.dto';
import {
  CreateInventoryCategoryDto,
  UpdateInventoryCategoryDto,
} from '../dto/inventory-category.dto';
import { QueryInventoryDto } from '../dto/query-inventory.dto';
import { UpdateInventoryProductDto } from '../dto/update-inventory-product.dto';
import { UpdateInventoryVariantDto } from '../dto/update-inventory-variant.dto';
import { InventoryCategoriesService } from '../services/inventory-categories.service';
import { InventoryProductsService } from '../services/inventory-products.service';
import { InventoryStockQueryService } from '../services/inventory-stock-query.service';
import { InventoryVariantsService } from '../services/inventory-variants.service';

@Controller('inventory')
export class InventoryProductsController {
  constructor(
    private readonly categoriesService: InventoryCategoriesService,
    private readonly productsService: InventoryProductsService,
    private readonly variantsService: InventoryVariantsService,
    private readonly stockQueryService: InventoryStockQueryService,
  ) {}

  @Get('kpis')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  getKpis(@Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string) {
    return this.stockQueryService.getKpiSummary(warehouseId);
  }

  @Get('categories')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findAllCategories() {
    return this.categoriesService.findAll();
  }

  @Post('categories')
  @RequirePermissions('create:inventory', 'create:plans')
  createCategory(@Body() dto: CreateInventoryCategoryDto) {
    return this.categoriesService.create(dto);
  }

  @Patch('categories/:id')
  @RequirePermissions('update:inventory', 'update:plans')
  updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInventoryCategoryDto) {
    return this.categoriesService.update(id, dto);
  }

  @Delete('categories/:id')
  @RequirePermissions('delete:inventory', 'delete:plans')
  removeCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoriesService.remove(id);
  }

  @Get('products')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findAllProducts(@Query() query: QueryInventoryDto) {
    return this.productsService.findAllProducts(query);
  }

  @Get('products/:id')
  @RequirePermissions('read:inventory', 'read:plans', 'attend:aps', 'create:eventualities')
  findOneProduct(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.findOneProduct(id);
  }

  @Post('products')
  @RequirePermissions('create:inventory', 'create:plans')
  createProduct(@Body() dto: CreateInventoryProductDto, @CurrentUser() user?: JwtPayload) {
    return this.productsService.createProduct(dto, user?.userId);
  }

  @Patch('products/:id')
  @RequirePermissions('update:inventory', 'update:plans')
  updateProduct(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInventoryProductDto) {
    return this.productsService.updateProduct(id, dto);
  }

  @Delete('products/:id')
  @RequirePermissions('delete:inventory', 'delete:plans')
  removeProduct(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.removeProduct(id);
  }

  @Post('products/:productId/variants')
  @RequirePermissions('create:inventory', 'update:inventory', 'create:plans')
  addVariant(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateInventoryVariantInputDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.variantsService.addVariant(productId, dto, user?.userId);
  }

  @Patch('variants/:variantId')
  @RequirePermissions('update:inventory', 'update:plans')
  updateVariant(
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateInventoryVariantDto,
  ) {
    return this.variantsService.updateVariant(variantId, dto);
  }

  @Delete('variants/:variantId')
  @RequirePermissions('delete:inventory', 'delete:plans')
  removeVariant(@Param('variantId', ParseUUIDPipe) variantId: string) {
    return this.variantsService.removeVariant(variantId);
  }
}
