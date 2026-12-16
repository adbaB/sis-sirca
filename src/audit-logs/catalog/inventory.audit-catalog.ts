import type { InventoryActiveIngredientsController } from '../../inventory/controllers/inventory-active-ingredients.controller';
import type { InventoryAdjustmentsController } from '../../inventory/controllers/inventory-adjustments.controller';
import type { InventoryProductsController } from '../../inventory/controllers/inventory-products.controller';
import type { InventoryStockController } from '../../inventory/controllers/inventory-stock.controller';
import type { InventoryTransfersController } from '../../inventory/controllers/inventory-transfers.controller';
import type { InventoryWarehousesController } from '../../inventory/controllers/inventory-warehouses.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const INVENTORY_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<InventoryActiveIngredientsController>(
    'InventoryActiveIngredientsController',
    {
      create: {
        module: M.INVENTORY,
        action: 'INVENTORY_INGREDIENT_CREATE',
        label: 'Creó principio activo',
        entityType: 'InventoryActiveIngredient',
      },
    },
  ),
  ...defineControllerCatalog<InventoryAdjustmentsController>('InventoryAdjustmentsController', {
    downloadAdjustmentPdf: {
      module: M.INVENTORY,
      action: 'INVENTORY_ADJUSTMENT_PDF',
      label: 'Descargó acta PDF de ajuste de inventario',
      entityType: 'InventoryAdjustment',
      entityIdParam: 'id',
    },
    createAndApply: {
      module: M.INVENTORY,
      action: 'INVENTORY_ADJUSTMENT_APPLY',
      label: 'Aplicó ajuste de inventario',
      entityType: 'InventoryAdjustment',
    },
  }),
  ...defineControllerCatalog<InventoryProductsController>('InventoryProductsController', {
    createCategory: {
      module: M.INVENTORY,
      action: 'INVENTORY_CATEGORY_CREATE',
      label: 'Creó categoría de inventario',
      entityType: 'InventoryCategory',
    },
    updateCategory: {
      module: M.INVENTORY,
      action: 'INVENTORY_CATEGORY_UPDATE',
      label: 'Actualizó categoría de inventario',
      entityType: 'InventoryCategory',
      entityIdParam: 'id',
    },
    removeCategory: {
      module: M.INVENTORY,
      action: 'INVENTORY_CATEGORY_DELETE',
      label: 'Eliminó categoría de inventario',
      entityType: 'InventoryCategory',
      entityIdParam: 'id',
    },
    createProduct: {
      module: M.INVENTORY,
      action: 'INVENTORY_PRODUCT_CREATE',
      label: 'Creó producto de inventario',
      entityType: 'InventoryProduct',
    },
    updateProduct: {
      module: M.INVENTORY,
      action: 'INVENTORY_PRODUCT_UPDATE',
      label: 'Actualizó producto de inventario',
      entityType: 'InventoryProduct',
      entityIdParam: 'id',
    },
    removeProduct: {
      module: M.INVENTORY,
      action: 'INVENTORY_PRODUCT_DELETE',
      label: 'Eliminó producto de inventario',
      entityType: 'InventoryProduct',
      entityIdParam: 'id',
    },
    addVariant: {
      module: M.INVENTORY,
      action: 'INVENTORY_VARIANT_CREATE',
      label: 'Agregó presentación de producto',
      entityType: 'InventoryVariant',
      entityIdParam: 'productId',
    },
    updateVariant: {
      module: M.INVENTORY,
      action: 'INVENTORY_VARIANT_UPDATE',
      label: 'Actualizó presentación de producto',
      entityType: 'InventoryVariant',
      entityIdParam: 'variantId',
    },
    removeVariant: {
      module: M.INVENTORY,
      action: 'INVENTORY_VARIANT_DELETE',
      label: 'Eliminó presentación de producto',
      entityType: 'InventoryVariant',
      entityIdParam: 'variantId',
    },
  }),
  ...defineControllerCatalog<InventoryStockController>('InventoryStockController', {
    updateBatchStatus: {
      module: M.INVENTORY,
      action: 'INVENTORY_BATCH_STATUS',
      label: 'Cambió estado de lote de inventario',
      entityType: 'InventoryBatch',
      entityIdParam: 'id',
    },
    updateBatchQuantity: {
      module: M.INVENTORY,
      action: 'INVENTORY_BATCH_QUANTITY',
      label: 'Ajustó cantidad de lote de inventario',
      entityType: 'InventoryBatch',
      entityIdParam: 'id',
    },
    registerBatchEntry: {
      module: M.INVENTORY,
      action: 'INVENTORY_BATCH_ENTRY',
      label: 'Registró ingreso de lote al inventario',
      entityType: 'InventoryBatch',
    },
    registerStockExit: {
      module: M.INVENTORY,
      action: 'INVENTORY_STOCK_EXIT',
      label: 'Registró salida de inventario',
      entityType: 'InventoryMovement',
    },
  }),
  ...defineControllerCatalog<InventoryWarehousesController>('InventoryWarehousesController', {
    create: {
      module: M.INVENTORY,
      action: 'INVENTORY_WAREHOUSE_CREATE',
      label: 'Creó almacén de inventario',
      entityType: 'InventoryWarehouse',
    },
    update: {
      module: M.INVENTORY,
      action: 'INVENTORY_WAREHOUSE_UPDATE',
      label: 'Actualizó almacén de inventario',
      entityType: 'InventoryWarehouse',
      entityIdParam: 'id',
    },
    remove: {
      module: M.INVENTORY,
      action: 'INVENTORY_WAREHOUSE_DELETE',
      label: 'Eliminó almacén de inventario',
      entityType: 'InventoryWarehouse',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<InventoryTransfersController>('InventoryTransfersController', {
    downloadTransferPdf: {
      module: M.INVENTORY,
      action: 'INVENTORY_TRANSFER_PDF',
      label: 'Descargó acta PDF de transferencia entre almacenes',
      entityType: 'InventoryTransfer',
      entityIdParam: 'id',
    },
    executeTransfer: {
      module: M.INVENTORY,
      action: 'INVENTORY_TRANSFER_CREATE',
      label: 'Ejecutó transferencia entre almacenes',
      entityType: 'InventoryTransfer',
    },
  }),
];
