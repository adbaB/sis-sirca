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
import type { EventualityExtractionDetail } from '../../eventualities/entities/eventuality-extraction-detail.entity';
import type { EventualityTreatmentItem } from '../../eventualities/entities/eventuality-treatment-item.entity';
import type { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import type { TreatmentApplicationOrder } from './treatment-application-order.entity';

@Entity('treatment_application_order_items')
@Index('IDX_taoi_order_id', ['orderId'])
@Index('IDX_taoi_treatment_item_id', ['treatmentItemId'])
@Index('IDX_taoi_variant_id', ['inventoryVariantId'])
@Index('IDX_taoi_movement_id', ['inventoryMovementId'])
@Index('IDX_taoi_eed_id', ['extractionDetailId'])
@Check('CHK_taoi_qty_ordered', '"quantity_ordered" > 0')
@Check('CHK_taoi_qty_applied', '"quantity_applied" >= 0')
@Check('CHK_taoi_unit_cost', '"unit_cost" >= 0')
@Check('CHK_taoi_total_cost', '"total_cost" >= 0')
export class TreatmentApplicationOrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne('TreatmentApplicationOrder', (order: TreatmentApplicationOrder) => order.items, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'FK_taoi_order' })
  order?: TreatmentApplicationOrder;

  @Column({ type: 'uuid', nullable: true, name: 'treatment_item_id' })
  treatmentItemId?: string | null;

  @ManyToOne('EventualityTreatmentItem', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'treatment_item_id', foreignKeyConstraintName: 'FK_taoi_treatment_item' })
  treatmentItem?: EventualityTreatmentItem | null;

  @Column({ type: 'uuid', nullable: true, name: 'inventory_variant_id' })
  inventoryVariantId?: string | null;

  @ManyToOne('InventoryProductVariant', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'inventory_variant_id', foreignKeyConstraintName: 'FK_taoi_variant' })
  variant?: InventoryProductVariant | null;

  @Column({ type: 'varchar', length: 255, name: 'medication_name' })
  medicationName: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  dosage?: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'administration_route' })
  administrationRoute?: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'quantity_ordered',
    transformer: decimalTransformer,
  })
  quantityOrdered: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 0,
    name: 'quantity_applied',
    transformer: decimalTransformer,
  })
  quantityApplied: number;

  @Column({ type: 'text', nullable: true })
  instructions?: string | null;

  @Column({ type: 'boolean', default: false, name: 'is_applied' })
  isApplied: boolean;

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
    precision: 12,
    scale: 2,
    default: 0,
    name: 'total_cost',
    transformer: decimalTransformer,
  })
  totalCost: number;

  @Column({ type: 'uuid', nullable: true, name: 'inventory_movement_id' })
  inventoryMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'inventory_movement_id', foreignKeyConstraintName: 'FK_taoi_movement' })
  inventoryMovement?: InventoryMovement | null;

  @Column({ type: 'uuid', nullable: true, name: 'extraction_detail_id' })
  extractionDetailId?: string | null;

  @ManyToOne('EventualityExtractionDetail', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'extraction_detail_id', foreignKeyConstraintName: 'FK_taoi_eed' })
  extractionDetail?: EventualityExtractionDetail | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
