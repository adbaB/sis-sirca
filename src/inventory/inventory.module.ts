import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemCounter } from '../common/entities/system-counter.entity';
import { InventoryActiveIngredientsController } from './controllers/inventory-active-ingredients.controller';
import { InventoryProductsController } from './controllers/inventory-products.controller';
import { InventoryStockController } from './controllers/inventory-stock.controller';
import { InventoryActiveIngredient } from './entities/inventory-active-ingredient.entity';
import { InventoryBatch } from './entities/inventory-batch.entity';
import { InventoryCategory } from './entities/inventory-category.entity';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { InventoryProduct } from './entities/inventory-product.entity';
import { InventoryProductVariant } from './entities/inventory-product-variant.entity';
import { InventoryActiveIngredientsService } from './services/inventory-active-ingredients.service';
import { InventoryCategoriesService } from './services/inventory-categories.service';
import { InventoryProductsService } from './services/inventory-products.service';
import { InventoryStockService } from './services/inventory-stock.service';
import { InventoryVariantsService } from './services/inventory-variants.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SystemCounter,
      InventoryCategory,
      InventoryActiveIngredient,
      InventoryProduct,
      InventoryProductVariant,
      InventoryBatch,
      InventoryMovement,
    ]),
  ],
  controllers: [
    InventoryProductsController,
    InventoryStockController,
    InventoryActiveIngredientsController,
  ],
  providers: [
    InventoryCategoriesService,
    InventoryActiveIngredientsService,
    InventoryStockService,
    InventoryVariantsService,
    InventoryProductsService,
  ],
  exports: [
    InventoryCategoriesService,
    InventoryActiveIngredientsService,
    InventoryStockService,
    InventoryVariantsService,
    InventoryProductsService,
  ],
})
export class InventoryModule {}
