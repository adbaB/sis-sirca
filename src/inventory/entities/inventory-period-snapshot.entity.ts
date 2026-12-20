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
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import type { InventoryBatch } from './inventory-batch.entity';
import type { InventoryProductVariant } from './inventory-product-variant.entity';
import type { InventoryWarehouse } from './inventory-warehouse.entity';

@Entity('inventory_period_snapshots')
@Index(
  'UQ_inv_period_snapshots_month_wh_var_layer',
  ['periodMonth', 'warehouseId', 'variantId', 'batchNumber', 'layerUnitCostBs'],
  { unique: true },
)
@Index('IDX_inv_period_snapshots_month_wh', ['periodMonth', 'warehouseId'])
@Index('IDX_inv_period_snapshots_variant', ['variantId'])
@Index('IDX_inv_period_snapshots_batch', ['batchId'])
@Check('CHK_inv_snap_closing_stock', '"closing_stock" >= 0')
@Check('CHK_inv_snap_closing_usd', '"closing_value_usd" >= 0')
@Check('CHK_inv_snap_closing_bs', '"closing_value_bs" >= 0')
@Check('CHK_inv_snap_unit_cost_bs', '"closing_unit_cost_bs" >= 0')
@Check('CHK_inv_snap_layer_unit_cost_bs', '"layer_unit_cost_bs" >= 0')
export class InventoryPeriodSnapshot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 7, name: 'period_month' })
  periodMonth: string;

  @Column({ type: 'timestamptz', name: 'cutoff_at' })
  cutoffAt: Date;

  @Column({ type: 'uuid', name: 'warehouse_id' })
  warehouseId: string;

  @ManyToOne('InventoryWarehouse', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id', foreignKeyConstraintName: 'FK_inv_snap_warehouse' })
  warehouse?: InventoryWarehouse;

  @Column({ type: 'uuid', name: 'variant_id' })
  variantId: string;

  @ManyToOne('InventoryProductVariant', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'variant_id', foreignKeyConstraintName: 'FK_inv_snap_variant' })
  variant?: InventoryProductVariant;

  @Column({ type: 'uuid', nullable: true, name: 'batch_id' })
  batchId?: string | null;

  @ManyToOne('InventoryBatch', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'FK_inv_snap_batch' })
  batch?: InventoryBatch | null;

  @Column({ type: 'varchar', length: 80, default: 'SIN-LOTE', name: 'batch_number' })
  batchNumber: string;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    name: 'layer_unit_cost_bs',
    transformer: decimalTransformer,
  })
  layerUnitCostBs: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'closing_stock',
    transformer: decimalTransformer,
  })
  closingStock: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    name: 'closing_value_usd',
    transformer: decimalTransformer,
  })
  closingValueUsd: number;

  @Column({
    type: 'numeric',
    precision: 16,
    scale: 2,
    default: 0,
    name: 'closing_value_bs',
    transformer: decimalTransformer,
  })
  closingValueBs: number;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    name: 'closing_unit_cost_bs',
    transformer: decimalTransformer,
  })
  closingUnitCostBs: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
