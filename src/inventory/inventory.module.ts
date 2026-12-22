import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemCounter } from '../common/entities/system-counter.entity';
import { PdfModule } from '../pdf/pdf.module';
import { Role } from '../roles/entities/role.entity';
import { InventoryActiveIngredientsController } from './controllers/inventory-active-ingredients.controller';
import { InventorySnapshotCron } from './crons/inventory-snapshot.cron';
import { InventoryAdjustmentsController } from './controllers/inventory-adjustments.controller';
import { InventoryProductsController } from './controllers/inventory-products.controller';
import { InventoryStockController } from './controllers/inventory-stock.controller';
import { InventoryTransfersController } from './controllers/inventory-transfers.controller';
import { InventoryWarehousesController } from './controllers/inventory-warehouses.controller';
import { InventoryActiveIngredient } from './entities/inventory-active-ingredient.entity';
import { InventoryAdjustmentDocument } from './entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentItem } from './entities/inventory-adjustment-item.entity';
import { InventoryBatch } from './entities/inventory-batch.entity';
import { InventoryCategory } from './entities/inventory-category.entity';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { InventoryPeriodSnapshot } from './entities/inventory-period-snapshot.entity';
import { InventoryProduct } from './entities/inventory-product.entity';
import { InventoryProductVariant } from './entities/inventory-product-variant.entity';
import { InventoryTransferItem } from './entities/inventory-transfer-item.entity';
import { InventoryTransfer } from './entities/inventory-transfer.entity';
import { InventoryWarehouse } from './entities/inventory-warehouse.entity';
import { StaffDispensationRecord } from './entities/staff-dispensation-record.entity';
import { InventoryActiveIngredientsService } from './services/inventory-active-ingredients.service';
import { InventoryAdjustmentsQueryService } from './services/inventory-adjustments-query.service';
import { InventoryAdjustmentsService } from './services/inventory-adjustments.service';
import { InventoryCategoriesService } from './services/inventory-categories.service';
import { InventoryPdfService } from './services/inventory-pdf.service';
import { InventoryPeriodSnapshotService } from './services/inventory-period-snapshot.service';
import { InventoryProductsService } from './services/inventory-products.service';
import { InventoryStockQueryService } from './services/inventory-stock-query.service';
import { InventoryStockService } from './services/inventory-stock.service';
import { InventoryTransfersQueryService } from './services/inventory-transfers-query.service';
import { InventoryTransfersService } from './services/inventory-transfers.service';
import { InventoryVariantsService } from './services/inventory-variants.service';
import { InventoryWarehousesService } from './services/inventory-warehouses.service';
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
      InventoryPeriodSnapshot,
      InventoryAdjustmentDocument,
      InventoryAdjustmentItem,
      InventoryWarehouse,
      InventoryTransfer,
      InventoryTransferItem,
      StaffDispensationRecord,
      Role,
    ]),
  ],
  controllers: [
    InventoryWarehousesController,
    InventoryTransfersController,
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
    InventoryWarehousesService,
    InventoryTransfersQueryService,
    InventoryTransfersService,
    InventoryPeriodSnapshotService,
    InventorySnapshotCron,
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
    InventoryWarehousesService,
    InventoryTransfersQueryService,
    InventoryTransfersService,
    InventoryPeriodSnapshotService,
    StaffDispensationService,
  ],
})
export class InventoryModule {}
