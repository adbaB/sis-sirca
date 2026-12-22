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
import type { MedicalService } from '../../plans/entities/medical-service.entity';
import { EventualityType } from '../enums/eventuality.enum';
import { ConsumptionCategory } from './eventuality-extraction-detail.entity';

const CHECK_EVENTUALITY_TYPE = `"eventuality_type" IN ('EMERGENCY', 'HOSPITALIZATION', 'APS', 'CONSULTATION', 'STUDY')`;
const CHECK_CATEGORY = `"category" IN ('MEDICAMENTO', 'MATERIAL', 'SERVICIO')`;

@Entity('eventuality_type_fixed_charges')
@Index('IDX_etfc_type_active_sort', ['eventualityType', 'isActive', 'sortOrder'])
@Index('IDX_etfc_medical_service_id', ['medicalServiceId'])
@Check('CHK_etfc_eventuality_type', CHECK_EVENTUALITY_TYPE)
@Check('CHK_etfc_category', CHECK_CATEGORY)
@Check('CHK_etfc_quantity', '"quantity" > 0')
@Check('CHK_etfc_unit_cost', '"unit_cost" >= 0')
@Check('CHK_etfc_sort_order', '"sort_order" >= 0')
export class EventualityTypeFixedCharge {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, name: 'eventuality_type' })
  eventualityType: EventualityType;

  @Column({ type: 'uuid', name: 'medical_service_id' })
  medicalServiceId: string;

  @ManyToOne('MedicalService', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'medical_service_id',
    foreignKeyConstraintName: 'FK_etfc_medical_service',
  })
  medicalService?: MedicalService;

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

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @Column({ type: 'int', default: 0, name: 'sort_order' })
  sortOrder: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
