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
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import type { InventoryBatch } from './inventory-batch.entity';
import type { InventoryMovement } from './inventory-movement.entity';
import type { InventoryProductVariant } from './inventory-product-variant.entity';
import type { InventoryTransfer } from './inventory-transfer.entity';

@Entity('inventory_transfer_items')
@Index('IDX_inv_transfer_items_transfer_id', ['transferId'])
@Index('IDX_inv_transfer_items_variant_id', ['variantId'])
@Index('IDX_inv_transfer_items_src_batch', ['sourceBatchId'])
@Index('IDX_inv_transfer_items_dst_batch', ['destinationBatchId'])
@Index('IDX_inv_transfer_items_out_mov', ['outMovementId'])
@Index('IDX_inv_transfer_items_in_mov', ['inMovementId'])
@Check('CHK_inv_transfer_items_qty', '"quantity" > 0')
@Check('CHK_inv_transfer_items_unit_cost', '"unit_cost" >= 0')
@Check('CHK_inv_transfer_items_unit_cost_bs', '"unit_cost_bs" >= 0')
export class InventoryTransferItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'transfer_id' })
  transferId: string;

  @ManyToOne('InventoryTransfer', (transfer: InventoryTransfer) => transfer.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'transfer_id', foreignKeyConstraintName: 'FK_inv_transfer_items_transfer' })
  transfer?: InventoryTransfer;

  @Column({ type: 'uuid', name: 'variant_id' })
  variantId: string;

  @ManyToOne('InventoryProductVariant', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'variant_id', foreignKeyConstraintName: 'FK_inv_transfer_items_variant' })
  variant?: InventoryProductVariant;

  @Column({ type: 'uuid', name: 'source_batch_id' })
  sourceBatchId: string;

  @ManyToOne('InventoryBatch', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'source_batch_id',
    foreignKeyConstraintName: 'FK_inv_transfer_items_src_batch',
  })
  sourceBatch?: InventoryBatch;

  @Column({ type: 'uuid', name: 'destination_batch_id' })
  destinationBatchId: string;

  @ManyToOne('InventoryBatch', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'destination_batch_id',
    foreignKeyConstraintName: 'FK_inv_transfer_items_dst_batch',
  })
  destinationBatch?: InventoryBatch;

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

  @Column({ type: 'uuid', nullable: true, name: 'out_movement_id' })
  outMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'out_movement_id',
    foreignKeyConstraintName: 'FK_inv_transfer_items_out_mov',
  })
  outMovement?: InventoryMovement | null;

  @Column({ type: 'uuid', nullable: true, name: 'in_movement_id' })
  inMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'in_movement_id', foreignKeyConstraintName: 'FK_inv_transfer_items_in_mov' })
  inMovement?: InventoryMovement | null;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
