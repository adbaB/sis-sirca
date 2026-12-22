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
import type { InventoryAdjustmentDocument } from './inventory-adjustment-document.entity';
import type { InventoryBatch } from './inventory-batch.entity';
import type { InventoryMovement } from './inventory-movement.entity';
import type { InventoryProductVariant } from './inventory-product-variant.entity';

export enum InventoryAdjustmentDirection {
  POSITIVE = 'POSITIVE',
  NEGATIVE = 'NEGATIVE',
}

@Entity('inventory_adjustment_items')
@Index('IDX_inv_adj_items_doc_id', ['adjustmentDocumentId'])
@Index('IDX_inv_adj_items_variant_id', ['variantId'])
@Index('IDX_inv_adj_items_batch_id', ['batchId'])
@Index('IDX_inv_adj_items_movement_id', ['movementId'])
@Check('CHK_inv_adj_items_dir', `"direction" IN ('POSITIVE', 'NEGATIVE')`)
@Check('CHK_inv_adj_items_theoretical', '"theoretical_stock" >= 0')
@Check('CHK_inv_adj_items_physical', '"physical_stock" >= 0')
@Check('CHK_inv_adj_items_delta', '"delta_quantity" > 0')
@Check('CHK_inv_adj_items_unit_cost', '"unit_cost" >= 0')
@Check('CHK_inv_adj_items_unit_cost_bs', '"unit_cost_bs" >= 0')
export class InventoryAdjustmentItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'adjustment_document_id' })
  adjustmentDocumentId: string;

  @ManyToOne('InventoryAdjustmentDocument', (doc: InventoryAdjustmentDocument) => doc.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'adjustment_document_id', foreignKeyConstraintName: 'FK_inv_adj_items_doc' })
  adjustmentDocument?: InventoryAdjustmentDocument;

  @Column({ type: 'uuid', name: 'variant_id' })
  variantId: string;

  @ManyToOne('InventoryProductVariant', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'variant_id', foreignKeyConstraintName: 'FK_inv_adj_items_variant' })
  variant?: InventoryProductVariant;

  @Column({ type: 'uuid', nullable: true, name: 'batch_id' })
  batchId?: string | null;

  @ManyToOne('InventoryBatch', { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'FK_inv_adj_items_batch' })
  batch?: InventoryBatch | null;

  @Column({ type: 'varchar', length: 15 })
  direction: InventoryAdjustmentDirection;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'theoretical_stock',
    transformer: decimalTransformer,
  })
  theoreticalStock: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'physical_stock',
    transformer: decimalTransformer,
  })
  physicalStock: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'delta_quantity',
    transformer: decimalTransformer,
  })
  deltaQuantity: number;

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

  @Column({ type: 'uuid', nullable: true, name: 'movement_id' })
  movementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'movement_id', foreignKeyConstraintName: 'FK_inv_adj_items_movement' })
  movement?: InventoryMovement | null;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
