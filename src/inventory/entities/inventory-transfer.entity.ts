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
import type { InventoryTransferItem } from './inventory-transfer-item.entity';
import type { InventoryWarehouse } from './inventory-warehouse.entity';

@Entity('inventory_transfers')
@Index('UQ_inv_transfers_number', ['transferNumber'], { unique: true })
@Index('IDX_inv_transfers_source_wh', ['sourceWarehouseId'])
@Index('IDX_inv_transfers_dest_wh', ['destinationWarehouseId'])
@Index('IDX_inv_transfers_user_id', ['performedByUserId'])
@Check('CHK_inv_transfers_diff_wh', '"source_warehouse_id" <> "destination_warehouse_id"')
@Check('CHK_inv_transfers_total_units', '"total_units" >= 0')
@Check('CHK_inv_transfers_total_cost', '"total_cost" >= 0')
@Check('CHK_inv_transfers_total_cost_bs', '"total_cost_bs" >= 0')
export class InventoryTransfer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, name: 'transfer_number' })
  transferNumber: string;

  @Column({ type: 'uuid', name: 'source_warehouse_id' })
  sourceWarehouseId: string;

  @ManyToOne('InventoryWarehouse', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'source_warehouse_id',
    foreignKeyConstraintName: 'FK_inv_transfers_source_wh',
  })
  sourceWarehouse?: InventoryWarehouse;

  @Column({ type: 'uuid', name: 'destination_warehouse_id' })
  destinationWarehouseId: string;

  @ManyToOne('InventoryWarehouse', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'destination_warehouse_id',
    foreignKeyConstraintName: 'FK_inv_transfers_dest_wh',
  })
  destinationWarehouse?: InventoryWarehouse;

  @Column({ type: 'timestamptz', name: 'transfer_date', default: () => 'now()' })
  transferDate: Date;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'total_units',
    transformer: decimalTransformer,
  })
  totalUnits: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    name: 'total_cost',
    transformer: decimalTransformer,
  })
  totalCost: number;

  @Column({
    type: 'numeric',
    precision: 16,
    scale: 2,
    default: 0,
    name: 'total_cost_bs',
    transformer: decimalTransformer,
  })
  totalCostBs: number;

  @Column({ type: 'uuid', name: 'performed_by_user_id' })
  performedByUserId: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'performed_by_user_id', foreignKeyConstraintName: 'FK_inv_transfers_user' })
  performedByUser?: User;

  @OneToMany('InventoryTransferItem', (item: InventoryTransferItem) => item.transfer)
  items?: InventoryTransferItem[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
