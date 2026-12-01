import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemCounter } from '../common/entities/system-counter.entity';
import { PdfModule } from '../pdf/pdf.module';
import { InventoryActiveIngredientsController } from './controllers/inventory-active-ingredients.controller';
import { InventoryAdjustmentsController } from './controllers/inventory-adjustments.controller';
import { InventoryProductsController } from './controllers/inventory-products.controller';
import { InventoryStockController } from './controllers/inventory-stock.controller';
import { InventoryActiveIngredient } from './entities/inventory-active-ingredient.entity';
import { InventoryAdjustmentDocument } from './entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentItem } from './entities/inventory-adjustment-item.entity';
import { InventoryBatch } from './entities/inventory-batch.entity';
import { InventoryCategory } from './entities/inventory-category.entity';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { InventoryProduct } from './entities/inventory-product.entity';
import { InventoryProductVariant } from './entities/inventory-product-variant.entity';
import { StaffDispensationRecord } from './entities/staff-dispensation-record.entity';
import { InventoryActiveIngredientsService } from './services/inventory-active-ingredients.service';
import { InventoryAdjustmentsQueryService } from './services/inventory-adjustments-query.service';
import { InventoryAdjustmentsService } from './services/inventory-adjustments.service';
import { InventoryCategoriesService } from './services/inventory-categories.service';
import { InventoryPdfService } from './services/inventory-pdf.service';
import { InventoryProductsService } from './services/inventory-products.service';
import { InventoryStockQueryService } from './services/inventory-stock-query.service';
import { InventoryStockService } from './services/inventory-stock.service';
import { InventoryVariantsService } from './services/inventory-variants.service';
import { StaffDispensationService } from './services/staff-dispensation.service';

@Module({
  imports: [
    PdfModule,
    TypeOrmModule.forFeature([
      SystemCounter,
      InventoryCategory,
      InventoryActiveIngredient,
      InventoryProduct,
      InventoryProductVariant,
      InventoryBatch,
      InventoryMovement,
      InventoryAdjustmentDocument,
      InventoryAdjustmentItem,
      StaffDispensationRecord,
    ]),
  ],
  controllers: [
    InventoryProductsController,
    InventoryStockController,
    InventoryAdjustmentsController,
    InventoryActiveIngredientsController,
  ],
  providers: [
    InventoryCategoriesService,
    InventoryActiveIngredientsService,
    InventoryStockService,
    InventoryStockQueryService,
    InventoryAdjustmentsQueryService,
    InventoryAdjustmentsService,
    InventoryPdfService,
    InventoryVariantsService,
    InventoryProductsService,
    StaffDispensationService,
  ],
  exports: [
    InventoryCategoriesService,
    InventoryActiveIngredientsService,
    InventoryStockService,
    InventoryStockQueryService,
    InventoryAdjustmentsQueryService,
    InventoryAdjustmentsService,
    InventoryVariantsService,
    InventoryProductsService,
    StaffDispensationService,
  ],
})
export class InventoryModule {}
