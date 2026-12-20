import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import type { User } from '../../users/entities/user.entity';
import type { InventoryAdjustmentItem } from './inventory-adjustment-item.entity';
import type { InventoryWarehouse } from './inventory-warehouse.entity';

export enum InventoryAdjustmentReasonCategory {
  PHYSICAL_COUNT = 'PHYSICAL_COUNT',
  DAMAGE_LOSS = 'DAMAGE_LOSS',
  EXPIRATION_WRITE_OFF = 'EXPIRATION_WRITE_OFF',
  DATA_CORRECTION = 'DATA_CORRECTION',
  OTHER = 'OTHER',
}

@Entity('inventory_adjustment_documents')
@Index('UQ_inv_adj_docs_number', ['documentNumber'], { unique: true })
@Index('IDX_inv_adj_docs_warehouse_id', ['warehouseId'])
@Index('IDX_inv_adj_docs_user_id', ['performedByUserId'])
@Check(
  'CHK_inv_adj_reason_cat',
  `"reason_category" IN ('PHYSICAL_COUNT', 'DAMAGE_LOSS', 'EXPIRATION_WRITE_OFF', 'DATA_CORRECTION', 'OTHER')`,
)
@Check('CHK_inv_adj_docs_pos_units', '"total_positive_units" >= 0')
@Check('CHK_inv_adj_docs_neg_units', '"total_negative_units" >= 0')
export class InventoryAdjustmentDocument {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, name: 'document_number' })
  documentNumber: string;

  @Column({ type: 'uuid', name: 'warehouse_id' })
  warehouseId: string;

  @ManyToOne('InventoryWarehouse', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id', foreignKeyConstraintName: 'FK_inv_adj_docs_warehouse' })
  warehouse?: InventoryWarehouse;

  @Column({ type: 'timestamptz', name: 'adjustment_date', default: () => 'now()' })
  adjustmentDate: Date;

  @Column({ type: 'varchar', length: 40, name: 'reason_category' })
  reasonCategory: InventoryAdjustmentReasonCategory;

  @Column({ type: 'text', name: 'reason_notes' })
  reasonNotes: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'total_positive_units',
    transformer: decimalTransformer,
  })
  totalPositiveUnits: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'total_negative_units',
    transformer: decimalTransformer,
  })
  totalNegativeUnits: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    name: 'net_cost_impact',
    transformer: decimalTransformer,
  })
  netCostImpact: number;

  @Column({
    type: 'numeric',
    precision: 16,
    scale: 2,
    default: 0,
    name: 'net_cost_impact_bs',
    transformer: decimalTransformer,
  })
  netCostImpactBs: number;

  @Column({ type: 'uuid', name: 'performed_by_user_id' })
  performedByUserId: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'performed_by_user_id', foreignKeyConstraintName: 'FK_inv_adj_docs_user' })
  performedByUser?: User;

  @OneToMany('InventoryAdjustmentItem', (item: InventoryAdjustmentItem) => item.adjustmentDocument)
  items?: InventoryAdjustmentItem[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
