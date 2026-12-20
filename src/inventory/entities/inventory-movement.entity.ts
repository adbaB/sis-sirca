import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  decimalTransformer,
  nullableDecimalTransformer,
} from '../../common/transformers/decimal.transformer';
import type { InventoryBatch } from './inventory-batch.entity';
import type { InventoryProductVariant } from './inventory-product-variant.entity';
import type { InventoryTransfer } from './inventory-transfer.entity';
import type { InventoryWarehouse } from './inventory-warehouse.entity';

export enum InventoryMovementType {
  ENTRY_INITIAL = 'ENTRY_INITIAL',
  ENTRY_PURCHASE = 'ENTRY_PURCHASE',
  ENTRY_ADJUSTMENT = 'ENTRY_ADJUSTMENT',
  ENTRY_RETURN = 'ENTRY_RETURN',
  QUARANTINE_IN = 'QUARANTINE_IN',
  QUARANTINE_OUT = 'QUARANTINE_OUT',
  TRANSFER_OUT = 'TRANSFER_OUT',
  TRANSFER_IN = 'TRANSFER_IN',
  EXIT_NURSING_APPLICATION = 'EXIT_NURSING_APPLICATION',
  EXIT_DISPENSATION = 'EXIT_DISPENSATION',
  EXIT_EVENTUALITY = 'EXIT_EVENTUALITY',
  EXIT_ADJUSTMENT = 'EXIT_ADJUSTMENT',
  EXIT_EXPIRED = 'EXIT_EXPIRED',
}

@Entity('inventory_movements')
@Index('IDX_inv_movements_variant_id', ['variantId'])
@Index('IDX_inv_movements_batch_id', ['batchId'])
@Index('IDX_inv_movements_warehouse_id', ['warehouseId'])
@Index('IDX_inv_movements_transfer_id', ['transferId'])
@Index('IDX_inv_movements_eventuality_id', ['eventualityId'])
@Index('IDX_inv_movements_user_id', ['performedByUserId'])
@Index('IDX_inv_movements_created_type', ['createdAt', 'movementType'])
@Index('IDX_inv_movements_wh_var_created', ['warehouseId', 'variantId', 'createdAt'])
@Check('CHK_inv_movements_quantity', '"quantity" > 0')
@Check('CHK_inv_movements_stock_before', '"stock_before" >= 0')
@Check('CHK_inv_movements_stock_after', '"stock_after" >= 0')
@Check('CHK_inv_movements_unit_cost', '"unit_cost" >= 0')
@Check('CHK_inv_movements_unit_cost_bs', '"unit_cost_bs" >= 0')
@Check('CHK_inv_movements_total_cost_bs', '"total_cost_bs" >= 0')
@Check('CHK_inv_movements_exchange_rate', '"exchange_rate" IS NULL OR "exchange_rate" > 0')
@Check(
  'CHK_inv_movements_type',
  `"movement_type" IN ('ENTRY_INITIAL', 'ENTRY_PURCHASE', 'ENTRY_ADJUSTMENT', 'ENTRY_RETURN', 'QUARANTINE_IN', 'QUARANTINE_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'EXIT_NURSING_APPLICATION', 'EXIT_DISPENSATION', 'EXIT_EVENTUALITY', 'EXIT_ADJUSTMENT', 'EXIT_EXPIRED')`,
)
export class InventoryMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'variant_id' })
  variantId: string;

  @ManyToOne('InventoryProductVariant', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'variant_id', foreignKeyConstraintName: 'FK_inv_movements_variant' })
  variant?: InventoryProductVariant;

  @Column({ type: 'uuid', nullable: true, name: 'batch_id' })
  batchId?: string | null;

  @ManyToOne('InventoryBatch', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'FK_inv_movements_batch' })
  batch?: InventoryBatch | null;

  @Column({ type: 'uuid', name: 'warehouse_id' })
  warehouseId: string;

  @ManyToOne('InventoryWarehouse', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id', foreignKeyConstraintName: 'FK_inv_movements_warehouse' })
  warehouse?: InventoryWarehouse;

  @Column({ type: 'uuid', nullable: true, name: 'transfer_id' })
  transferId?: string | null;

  @ManyToOne('InventoryTransfer', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'transfer_id', foreignKeyConstraintName: 'FK_inv_movements_transfer' })
  transfer?: InventoryTransfer | null;

  @Column({ type: 'varchar', length: 40, name: 'movement_type' })
  movementType: InventoryMovementType;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    transformer: decimalTransformer,
  })
  quantity: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'stock_before',
    transformer: decimalTransformer,
  })
  stockBefore: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'stock_after',
    transformer: decimalTransformer,
  })
  stockAfter: number;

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
    precision: 16,
    scale: 2,
    default: 0,
    name: 'total_cost_bs',
    transformer: decimalTransformer,
  })
  totalCostBs: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 4,
    nullable: true,
    name: 'exchange_rate',
    transformer: nullableDecimalTransformer,
  })
  exchangeRate?: number | null;

  @Column({ type: 'uuid', nullable: true, name: 'eventuality_id' })
  eventualityId?: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'performed_by_user_id' })
  performedByUserId?: string | null;

  @Column({ type: 'text', nullable: true, name: 'reason_or_notes' })
  reasonOrNotes?: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
