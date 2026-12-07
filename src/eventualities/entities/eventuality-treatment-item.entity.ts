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
import { nullableDecimalTransformer } from '../../common/transformers/decimal.transformer';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import type { Eventuality } from './eventuality.entity';

export enum TreatmentApplicationMode {
  AMBULATORY_RECIPE = 'AMBULATORY_RECIPE',
  NURSING_ORDER = 'NURSING_ORDER',
}

@Entity('eventuality_treatment_items')
@Check(
  'CHK_treatment_items_app_mode',
  `"application_mode" IN ('AMBULATORY_RECIPE', 'NURSING_ORDER')`,
)
@Check('CHK_treatment_items_qty_req', '"quantity_requested" IS NULL OR "quantity_requested" > 0')
export class EventualityTreatmentItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_treatment_items_eventuality_id')
  @Column({ type: 'uuid', name: 'eventuality_id' })
  eventualityId: string;

  @ManyToOne('Eventuality', { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'eventuality_id',
    foreignKeyConstraintName: 'FK_treatment_items_eventuality',
  })
  eventuality?: Eventuality;

  @Column({ type: 'varchar', length: 255, name: 'medication_name' })
  medicationName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  presentation?: string | null;

  @Column({ type: 'varchar', length: 150 })
  dosage: string;

  @Column({ type: 'varchar', length: 150 })
  frequency: string;

  @Column({ type: 'varchar', length: 150 })
  duration: string;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'administration_route' })
  administrationRoute?: string | null;

  @Column({ type: 'text', nullable: true })
  instructions?: string | null;

  @Index('IDX_treatment_items_variant_id')
  @Column({ type: 'uuid', name: 'inventory_variant_id', nullable: true })
  inventoryVariantId?: string | null;

  @ManyToOne('InventoryProductVariant', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventory_variant_id',
    foreignKeyConstraintName: 'FK_treatment_items_variant',
  })
  inventoryVariant?: InventoryProductVariant | null;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'application_mode',
    default: TreatmentApplicationMode.AMBULATORY_RECIPE,
  })
  applicationMode: TreatmentApplicationMode;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 3,
    name: 'quantity_requested',
    nullable: true,
    transformer: nullableDecimalTransformer,
  })
  quantityRequested?: number | null;

  @Column({ type: 'int', default: 0, name: 'sort_order' })
  sortOrder: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
