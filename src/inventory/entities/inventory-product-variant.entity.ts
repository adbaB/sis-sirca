import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  decimalTransformer,
  nullableDecimalTransformer,
} from '../../common/transformers/decimal.transformer';
import type { InventoryBatch } from './inventory-batch.entity';
import type { InventoryProduct } from './inventory-product.entity';
import type { WarehouseStockSummary } from '../helpers/inventory-warehouse-stock.helper';

export interface IngredientConcentrationItem {
  readonly ingredient: string;
  readonly amount: string;
}

@Entity('inventory_product_variants')
@Index('UQ_inventory_variants_sku_active', ['sku'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('IDX_inv_variants_product_id', ['productId'])
@Index('IDX_inv_variants_alt_code', ['alternativeCode'])
@Index('IDX_inv_variants_barcode', ['barcode'])
@Check('CHK_inv_variants_unit_cost', '"unit_cost" >= 0')
@Check('CHK_inv_variants_sale_price', '"sale_price" IS NULL OR "sale_price" >= 0')
@Check('CHK_inv_variants_current_stock', '"current_stock" >= 0')
@Check('CHK_inv_variants_min_stock', '"min_stock" >= 0')
@Check('CHK_inv_variants_max_stock', '"max_stock" IS NULL OR "max_stock" >= 0')
@Check('CHK_inv_variants_units_per_box', '"units_per_box" >= 1')
@Check('CHK_inv_variants_content_per_unit', '"content_per_unit" IS NULL OR "content_per_unit" > 0')
@Check(
  'CHK_inv_variants_default_usage_quantity',
  '"default_usage_quantity" IS NULL OR "default_usage_quantity" > 0',
)
export class InventoryProductVariant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne('InventoryProduct', (product: InventoryProduct) => product.variants, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'FK_inv_variants_product' })
  product?: InventoryProduct;

  @Column({ type: 'varchar', length: 60 })
  sku: string;

  @Column({ type: 'varchar', length: 80, nullable: true, name: 'alternative_code' })
  alternativeCode?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  barcode?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'sanitary_registry' })
  sanitaryRegistry?: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  concentration?: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'ingredient_concentrations' })
  ingredientConcentrations?: IngredientConcentrationItem[] | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  presentation?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'administration_route' })
  administrationRoute?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'size_or_gauge' })
  sizeOrGauge?: string | null;

  @Column({ type: 'varchar', length: 40, name: 'unit_of_measure', default: 'UNIDAD' })
  unitOfMeasure: string;

  @Column({ type: 'int', default: 1, name: 'units_per_box' })
  unitsPerBox: number;

  @Column({ type: 'boolean', default: false, name: 'is_measurable' })
  isMeasurable: boolean;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    nullable: true,
    name: 'content_per_unit',
    transformer: nullableDecimalTransformer,
  })
  contentPerUnit?: number | null;

  @Column({ type: 'varchar', length: 30, nullable: true, name: 'usage_unit' })
  usageUnit?: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    nullable: true,
    name: 'default_usage_quantity',
    transformer: nullableDecimalTransformer,
  })
  defaultUsageQuantity?: number | null;

  @Column({ type: 'varchar', length: 120, nullable: true, name: 'storage_location' })
  storageLocation?: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    name: 'unit_cost',
    transformer: decimalTransformer,
  })
  unitCost: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    name: 'unit_cost_bs',
    transformer: decimalTransformer,
  })
  unitCostBs: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    name: 'sale_price',
    transformer: nullableDecimalTransformer,
  })
  salePrice: number | null;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    name: 'sale_price_bs',
    transformer: nullableDecimalTransformer,
  })
  salePriceBs: number | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'current_stock',
    transformer: decimalTransformer,
  })
  currentStock: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'min_stock',
    transformer: decimalTransformer,
  })
  minStock: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    nullable: true,
    name: 'max_stock',
    transformer: nullableDecimalTransformer,
  })
  maxStock: number | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @OneToMany('InventoryBatch', (batch: InventoryBatch) => batch.variant)
  batches?: InventoryBatch[];

  /** Propiedad calculada en memoria para el desglose de stock por almacén. */
  warehouseStocks?: WarehouseStockSummary[];

  /** Stock disponible en el almacén filtrado cuando la consulta especifica `warehouseId`. */
  warehouseStock?: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date | null;
}
