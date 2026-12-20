import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { dateColumnTransformer } from '../../common/transformers/date.transformer';
import {
  decimalTransformer,
  nullableDecimalTransformer,
} from '../../common/transformers/decimal.transformer';
import type { InventoryProductVariant } from './inventory-product-variant.entity';
import type { InventoryWarehouse } from './inventory-warehouse.entity';

export enum InventoryBatchStatus {
  ACTIVE = 'ACTIVE',
  DEPLETED = 'DEPLETED',
  EXPIRED = 'EXPIRED',
  QUARANTINE = 'QUARANTINE',
}

@Entity('inventory_batches')
@Index('IDX_inv_batches_variant_id', ['variantId'])
@Index('IDX_inv_batches_warehouse_id', ['warehouseId'])
@Index('IDX_inv_batches_wh_variant_status', ['warehouseId', 'variantId', 'status'])
@Index('IDX_inv_batches_expiration_date', ['expirationDate'])
@Check('CHK_inv_batches_initial_qty', '"initial_quantity" > 0')
@Check('CHK_inv_batches_available_qty', '"available_quantity" >= 0')
@Check('CHK_inv_batches_unit_cost', '"unit_cost" >= 0')
@Check('CHK_inv_batches_unit_cost_bs', '"unit_cost_bs" >= 0')
@Check('CHK_inv_batches_exchange_rate', '"exchange_rate" IS NULL OR "exchange_rate" > 0')
@Check('CHK_inv_batches_status', `"status" IN ('ACTIVE', 'DEPLETED', 'EXPIRED', 'QUARANTINE')`)
export class InventoryBatch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'variant_id' })
  variantId: string;

  @ManyToOne('InventoryProductVariant', (variant: InventoryProductVariant) => variant.batches, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'variant_id', foreignKeyConstraintName: 'FK_inv_batches_variant' })
  variant?: InventoryProductVariant;

  @Column({ type: 'uuid', name: 'warehouse_id' })
  warehouseId: string;

  @ManyToOne('InventoryWarehouse', {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'warehouse_id', foreignKeyConstraintName: 'FK_inv_batches_warehouse' })
  warehouse?: InventoryWarehouse;

  @Column({ type: 'varchar', length: 80, name: 'batch_number' })
  batchNumber: string;

  @Column({ type: 'varchar', length: 150, nullable: true, name: 'commercial_brand' })
  commercialBrand?: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  manufacturer?: string | null;

  @Column({
    type: 'date',
    nullable: true,
    name: 'expiration_date',
    transformer: dateColumnTransformer,
  })
  expirationDate?: Date | string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'initial_quantity',
    transformer: decimalTransformer,
  })
  initialQuantity: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'available_quantity',
    transformer: decimalTransformer,
  })
  availableQuantity: number;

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
    scale: 4,
    nullable: true,
    name: 'exchange_rate',
    transformer: nullableDecimalTransformer,
  })
  exchangeRate?: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'supplier_name' })
  supplierName?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'invoice_reference' })
  invoiceReference?: string | null;

  @Column({ type: 'varchar', length: 20, default: InventoryBatchStatus.ACTIVE })
  status: InventoryBatchStatus;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
