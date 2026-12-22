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
import type { Eventuality } from './eventuality.entity';
import type { MedicalService } from '../../plans/entities/medical-service.entity';
import type { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import type { User } from '../../users/entities/user.entity';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';

export enum ConsumptionCategory {
  MEDICAMENTO = 'MEDICAMENTO',
  MATERIAL = 'MATERIAL',
  SERVICIO = 'SERVICIO',
}

export enum ExtractionStatus {
  EXTRACTED = 'EXTRACTED',
  EDITED = 'EDITED',
  ADDED = 'ADDED',
  REMOVED = 'REMOVED',
}

export enum ExtractionSourceType {
  OCR = 'OCR',
  MANUAL = 'MANUAL',
  SIRCA_INVENTORY = 'SIRCA_INVENTORY',
  FIXED_CHARGE = 'FIXED_CHARGE',
}

@Entity('eventuality_extraction_details')
@Index('IDX_eed_eventuality_id', ['eventuality'])
@Index('IDX_eed_category', ['category'])
@Index('IDX_eed_source_type', ['sourceType'])
@Index('IDX_eed_inventory_variant_id', ['inventoryVariantId'])
@Index('IDX_eed_inventory_movement_id', ['inventoryMovementId'])
@Index('IDX_eed_return_movement_id', ['returnMovementId'])
@Index('IDX_eed_returned_by_user_id', ['returnedByUserId'])
@Check('CHK_eed_category', `"category" IN ('MEDICAMENTO', 'MATERIAL', 'SERVICIO')`)
@Check('CHK_eed_status', `"status" IN ('EXTRACTED', 'EDITED', 'ADDED', 'REMOVED')`)
@Check(
  'CHK_eed_source_type',
  `"source_type" IN ('OCR', 'MANUAL', 'SIRCA_INVENTORY', 'FIXED_CHARGE')`,
)
@Check('CHK_eed_quantity', '"quantity" > 0')
@Check('CHK_eed_returned_qty', '"returned_quantity" >= 0 AND "returned_quantity" <= "quantity"')
@Check('CHK_eed_unit_cost', '"unit_cost" >= 0')
@Check('CHK_eed_total_cost', '"total_cost" >= 0')
@Check('CHK_eed_sale_price', '"calculated_sale_price" >= 0')
export class EventualityExtractionDetail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('Eventuality', (evt: Eventuality) => evt.extractionDetails, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'eventuality_id', foreignKeyConstraintName: 'FK_eed_eventuality' })
  eventuality: Eventuality;

  @Column({ type: 'uuid', name: 'eventuality_id' })
  eventualityId: string;

  @Index('IDX_eed_medical_service_id')
  @Column({ type: 'uuid', name: 'medical_service_id', nullable: true })
  medicalServiceId?: string | null;

  @ManyToOne('MedicalService', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'medical_service_id',
    foreignKeyConstraintName: 'FK_eed_medical_service',
  })
  medicalService?: MedicalService | null;

  @Column({ type: 'varchar', length: 30 })
  category: ConsumptionCategory;

  @Column({ type: 'text', name: 'item_name' })
  itemName: string;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 3,
    default: 1.0,
    transformer: decimalTransformer,
  })
  quantity: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0.0,
    name: 'unit_cost',
    transformer: decimalTransformer,
  })
  unitCost: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0.0,
    name: 'total_cost',
    transformer: decimalTransformer,
  })
  totalCost: number;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'unit_cost_bs',
    nullable: true,
    transformer: decimalTransformer,
  })
  unitCostBs?: number | null;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    name: 'total_cost_bs',
    nullable: true,
    transformer: decimalTransformer,
  })
  totalCostBs?: number | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0.0,
    name: 'calculated_sale_price',
    transformer: decimalTransformer,
  })
  calculatedSalePrice: number;

  @Column({
    type: 'varchar',
    length: 20,
    default: ExtractionStatus.EXTRACTED,
  })
  status: ExtractionStatus;

  @Column({ type: 'text', name: 'raw_line_text', nullable: true })
  rawLineText?: string | null;

  @Index('IDX_eed_cutoff_date')
  @Column({ type: 'date', name: 'cutoff_date', nullable: true })
  cutoffDate?: string | Date | null;

  @Column({ type: 'text', name: 'source_file_url', nullable: true })
  sourceFileUrl?: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'source_type',
    default: ExtractionSourceType.MANUAL,
  })
  sourceType: ExtractionSourceType;

  @Column({ type: 'uuid', name: 'inventory_variant_id', nullable: true })
  inventoryVariantId?: string | null;

  @ManyToOne('InventoryProductVariant', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventory_variant_id',
    foreignKeyConstraintName: 'FK_eed_inventory_variant',
  })
  inventoryVariant?: InventoryProductVariant | null;

  @Column({ type: 'uuid', name: 'inventory_movement_id', nullable: true })
  inventoryMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventory_movement_id',
    foreignKeyConstraintName: 'FK_eed_inventory_movement',
  })
  inventoryMovement?: InventoryMovement | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 3,
    default: 0,
    name: 'returned_quantity',
    transformer: decimalTransformer,
  })
  returnedQuantity: number;

  @Column({ type: 'uuid', name: 'return_movement_id', nullable: true })
  returnMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'return_movement_id',
    foreignKeyConstraintName: 'FK_eed_return_movement',
  })
  returnMovement?: InventoryMovement | null;

  @Column({ type: 'timestamptz', name: 'returned_at', nullable: true })
  returnedAt?: Date | null;

  @Column({ type: 'uuid', name: 'returned_by_user_id', nullable: true })
  returnedByUserId?: string | null;

  @ManyToOne('User', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'returned_by_user_id',
    foreignKeyConstraintName: 'FK_eed_returned_by_user',
  })
  returnedByUser?: User | null;

  @Column({ type: 'text', name: 'return_reason', nullable: true })
  returnReason?: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
