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
import type { ContractPerson } from '../../contracts/entities/contract-person.entity';
import type { Doctor } from '../../doctors/entities/doctor.entity';
import type { Eventuality } from '../../eventualities/entities/eventuality.entity';
import type { InventoryWarehouse } from '../../inventory/entities/inventory-warehouse.entity';
import type { Person } from '../../persons/entities/person.entity';
import type { User } from '../../users/entities/user.entity';
import type { TreatmentApplicationMaterial } from './treatment-application-material.entity';
import type { TreatmentApplicationOrderItem } from './treatment-application-order-item.entity';

export enum TreatmentApplicationOrderStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  APPLIED = 'APPLIED',
  CANCELLED = 'CANCELLED',
}

export interface NursingVitalSigns {
  readonly ta?: string;
  readonly fc?: string;
  readonly fr?: string;
  readonly temp?: string;
  readonly satO2?: string;
  readonly notes?: string;
}

@Entity('treatment_application_orders')
@Index('UQ_tao_order_number', ['orderNumber'], { unique: true })
@Index('IDX_tao_eventuality_id', ['eventualityId'])
@Index('IDX_tao_person_id', ['personId'])
@Index('IDX_tao_contract_person_id', ['contractPersonId'])
@Index('IDX_tao_doctor_id', ['orderedByDoctorId'])
@Index('IDX_tao_ordered_user_id', ['orderedByUserId'])
@Index('IDX_tao_applied_user_id', ['appliedByUserId'])
@Index('IDX_tao_warehouse_id', ['warehouseId'])
@Index('IDX_tao_status', ['status'])
@Check('CHK_tao_status', `"status" IN ('PENDING', 'IN_PROGRESS', 'APPLIED', 'CANCELLED')`)
@Check('CHK_tao_total_inv_cost', '"total_inventory_cost" >= 0')
@Check('CHK_tao_total_cov_charged', '"total_coverage_charged" >= 0')
export class TreatmentApplicationOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, name: 'order_number' })
  orderNumber: string;

  @Column({ type: 'uuid', name: 'eventuality_id' })
  eventualityId: string;

  @ManyToOne('Eventuality', { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'eventuality_id', foreignKeyConstraintName: 'FK_tao_eventuality' })
  eventuality?: Eventuality;

  @Column({ type: 'uuid', name: 'person_id' })
  personId: string;

  @ManyToOne('Person', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'person_id', foreignKeyConstraintName: 'FK_tao_person' })
  person?: Person;

  @Column({ type: 'uuid', name: 'contract_person_id' })
  contractPersonId: string;

  @ManyToOne('ContractPerson', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'contract_person_id', foreignKeyConstraintName: 'FK_tao_contract_person' })
  contractPerson?: ContractPerson;

  @Column({ type: 'uuid', nullable: true, name: 'ordered_by_doctor_id' })
  orderedByDoctorId?: string | null;

  @ManyToOne('Doctor', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ordered_by_doctor_id', foreignKeyConstraintName: 'FK_tao_doctor' })
  orderedByDoctor?: Doctor | null;

  @Column({ type: 'uuid', name: 'ordered_by_user_id' })
  orderedByUserId: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ordered_by_user_id', foreignKeyConstraintName: 'FK_tao_ordered_user' })
  orderedByUser?: User;

  @Column({ type: 'uuid', nullable: true, name: 'applied_by_user_id' })
  appliedByUserId?: string | null;

  @ManyToOne('User', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'applied_by_user_id', foreignKeyConstraintName: 'FK_tao_applied_user' })
  appliedByUser?: User | null;

  @Column({ type: 'uuid', nullable: true, name: 'warehouse_id' })
  warehouseId?: string | null;

  @ManyToOne('InventoryWarehouse', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'warehouse_id', foreignKeyConstraintName: 'FK_tao_warehouse' })
  warehouse?: InventoryWarehouse | null;

  @Column({ type: 'varchar', length: 20, default: TreatmentApplicationOrderStatus.PENDING })
  status: TreatmentApplicationOrderStatus;

  @Column({ type: 'text', nullable: true, name: 'clinical_indications' })
  clinicalIndications?: string | null;

  @Column({ type: 'text', nullable: true, name: 'nursing_notes' })
  nursingNotes?: string | null;

  @Column({ type: 'jsonb', nullable: true, name: 'vital_signs' })
  vitalSigns?: NursingVitalSigns | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    name: 'total_inventory_cost',
    transformer: decimalTransformer,
  })
  totalInventoryCost: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    name: 'total_coverage_charged',
    transformer: decimalTransformer,
  })
  totalCoverageCharged: number;

  @Column({ type: 'timestamptz', nullable: true, name: 'started_at' })
  startedAt?: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'applied_at' })
  appliedAt?: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'cancelled_at' })
  cancelledAt?: Date | null;

  @Column({ type: 'text', nullable: true, name: 'cancellation_reason' })
  cancellationReason?: string | null;

  @OneToMany('TreatmentApplicationOrderItem', (item: TreatmentApplicationOrderItem) => item.order)
  items?: TreatmentApplicationOrderItem[];

  @OneToMany('TreatmentApplicationMaterial', (mat: TreatmentApplicationMaterial) => mat.order)
  materials?: TreatmentApplicationMaterial[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
