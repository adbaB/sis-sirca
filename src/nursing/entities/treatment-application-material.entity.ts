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
import type { EventualityExtractionDetail } from '../../eventualities/entities/eventuality-extraction-detail.entity';
import type { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import type { TreatmentApplicationOrder } from './treatment-application-order.entity';

@Entity('treatment_application_materials')
@Index('IDX_tam_order_id', ['orderId'])
@Index('IDX_tam_variant_id', ['inventoryVariantId'])
@Index('IDX_tam_movement_id', ['inventoryMovementId'])
@Index('IDX_tam_eed_id', ['extractionDetailId'])
@Check('CHK_tam_qty_used', '"quantity_used" > 0')
@Check('CHK_tam_unit_cost', '"unit_cost" >= 0')
@Check('CHK_tam_total_cost', '"total_cost" >= 0')
export class TreatmentApplicationMaterial {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne('TreatmentApplicationOrder', (order: TreatmentApplicationOrder) => order.materials, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'FK_tam_order' })
  order?: TreatmentApplicationOrder;

  @Column({ type: 'uuid', name: 'inventory_variant_id' })
  inventoryVariantId: string;

  @ManyToOne('InventoryProductVariant', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'inventory_variant_id', foreignKeyConstraintName: 'FK_tam_variant' })
  variant?: InventoryProductVariant | null;

  @Column({ type: 'varchar', length: 255, name: 'material_name' })
  materialName: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 3,
    name: 'quantity_used',
    transformer: decimalTransformer,
  })
  quantityUsed: number;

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
  @JoinColumn({ name: 'inventory_movement_id', foreignKeyConstraintName: 'FK_tam_movement' })
  inventoryMovement?: InventoryMovement | null;

  @Column({ type: 'uuid', nullable: true, name: 'extraction_detail_id' })
  extractionDetailId?: string | null;

  @ManyToOne('EventualityExtractionDetail', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'extraction_detail_id', foreignKeyConstraintName: 'FK_tam_eed' })
  extractionDetail?: EventualityExtractionDetail | null;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
