import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Person } from '../../persons/entities/person.entity';
import type { ContractPerson } from '../../contracts/entities/contract-person.entity';
import type { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import type { EventualityExtractionDetail } from './eventuality-extraction-detail.entity';
import type { EventualityMedicalReport } from './eventuality-medical-report.entity';
import type { EventualityMovement } from './eventuality-movement.entity';
import type { EventualityProviderInvoice } from './eventuality-provider-invoice.entity';
import type { EventualityTreatmentItem } from './eventuality-treatment-item.entity';
import type { EventualityServiceRequest } from './eventuality-service-request.entity';
import type { EventualityInterconsultation } from './eventuality-interconsultation.entity';
import type { Doctor } from '../../doctors/entities/doctor.entity';
import type { MedicalService } from '../../plans/entities/medical-service.entity';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import {
  EVENTUALITY_CHECK_BOOKING_CHANNEL as CHK_CHANNEL,
  EVENTUALITY_CHECK_BOOKING_POOL as CHK_POOL,
  EVENTUALITY_CHECK_PRIORITY_TIER as CHK_TIER,
  EVENTUALITY_CHECK_STATUS as CHK_STATUS,
  EVENTUALITY_CHECK_TYPE as CHK_TYPE,
  EventualityStatus,
  EventualityType,
} from '../enums/eventuality.enum';
import { BookingChannel, BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';

export { EventualityStatus, EventualityType };

const MONEY_COL = {
  type: 'decimal' as const,
  precision: 10,
  scale: 2,
  default: 0.0,
  transformer: decimalTransformer,
};
const fk = (name: string, foreignKeyConstraintName: string) => ({
  name,
  foreignKeyConstraintName,
});

@Entity('eventualities')
@Index('UQ_eventualities_claim_number', ['claimNumber'], {
  unique: true,
  where: `"claim_number" IS NOT NULL`,
})
@Index('IDX_eventualities_person_id', ['person'])
@Index('IDX_eventualities_contract_person_id', ['contractPerson'])
@Index('IDX_eventualities_coverage_period_id', ['coveragePeriod'])
@Index('IDX_eventualities_parent_id', ['parentEventuality'])
@Index('IDX_eventualities_type_status', ['type', 'status'])
@Index('IDX_eventualities_created_at', ['createdAt'])
@Check('CHK_eventualities_type', CHK_TYPE)
@Check('CHK_eventualities_status', CHK_STATUS)
@Check('CHK_eventualities_total_cost', '"total_cost" >= 0')
@Check('CHK_eventualities_total_coverage', '"total_coverage_deducted" >= 0')
@Check('CHK_eventualities_reserved_coverage', '"reserved_coverage_amount" >= 0')
@Check('CHK_eventualities_booking_pool', CHK_POOL)
@Check('CHK_eventualities_priority_tier', CHK_TIER)
@Check('CHK_eventualities_booking_channel', CHK_CHANNEL)
@Check('CHK_eventualities_postpone_count', '"postpone_count" >= 0')
export class Eventuality {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50, name: 'claim_number', nullable: true })
  claimNumber?: string | null;

  @Column({ type: 'varchar', length: 30 })
  type: EventualityType;

  @Column({ type: 'varchar', length: 30 })
  status: EventualityStatus;

  @ManyToOne('Person', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'person_id', foreignKeyConstraintName: 'FK_eventualities_person' })
  person: Person;

  @Column({ type: 'uuid', name: 'person_id' })
  personId: string;

  @ManyToOne('ContractPerson', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn(fk('contract_person_id', 'FK_eventualities_contract_person'))
  contractPerson: ContractPerson;

  @Column({ type: 'uuid', name: 'contract_person_id' })
  contractPersonId: string;

  @ManyToOne('ContractCoveragePeriod', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn(fk('coverage_period_id', 'FK_eventualities_coverage_period'))
  coveragePeriod: ContractCoveragePeriod;

  @Column({ type: 'uuid', name: 'coverage_period_id' })
  coveragePeriodId: string;

  @ManyToOne('Eventuality', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn(fk('parent_eventuality_id', 'FK_eventualities_parent'))
  parentEventuality?: Eventuality | null;

  @Column({ type: 'uuid', name: 'parent_eventuality_id', nullable: true })
  parentEventualityId?: string | null;

  @Index('IDX_eventualities_doctor_id')
  @Column({ type: 'uuid', name: 'doctor_id', nullable: true })
  doctorId?: string | null;

  @ManyToOne('Doctor', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn(fk('doctor_id', 'FK_eventualities_doctor'))
  doctor?: Doctor | null;

  @Index('IDX_eventualities_medical_service_id')
  @Column({ type: 'uuid', name: 'medical_service_id', nullable: true })
  medicalServiceId?: string | null;

  @ManyToOne('MedicalService', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn(fk('medical_service_id', 'FK_eventualities_medical_service'))
  medicalService?: MedicalService | null;

  @Column({ type: 'text', name: 'clinic_name', nullable: true })
  clinicName?: string | null;

  @Column({ type: 'timestamptz', name: 'admission_date', nullable: true })
  admissionDate?: Date | null;

  @Column({ type: 'timestamptz', name: 'discharge_date', nullable: true })
  dischargeDate?: Date | null;

  @Column({ type: 'text', name: 'medical_report_url', nullable: true })
  medicalReportUrl?: string | null;

  @Column({ type: 'text', name: 'medical_report_notes', nullable: true })
  medicalReportNotes?: string | null;

  @Column({ type: 'text', name: 'consumption_pdf_url', nullable: true })
  consumptionPdfUrl?: string | null;

  @Column({ type: 'varchar', length: 10, name: 'consumption_currency', nullable: true })
  consumptionCurrency?: 'USD' | 'Bs' | null;

  @Column({ type: 'date', name: 'exchange_rate_date', nullable: true })
  exchangeRateDate?: string | Date | null;

  @Column({ ...MONEY_COL, default: undefined, name: 'applied_exchange_rate', nullable: true })
  appliedExchangeRate?: number | null;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    default: 2.0,
    name: 'applied_factor',
    transformer: decimalTransformer,
  })
  appliedFactor: number;

  @Column({ ...MONEY_COL, name: 'total_cost' })
  totalCost: number;

  @Column({ ...MONEY_COL, name: 'total_coverage_deducted' })
  totalCoverageDeducted: number;

  @Column({ ...MONEY_COL, name: 'reserved_coverage_amount' })
  reservedCoverageAmount: number;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt?: Date | null;

  @Column({ type: 'boolean', default: false, name: 'requires_approval' })
  requiresApproval: boolean;

  @Column({ type: 'timestamptz', name: 'approved_at', nullable: true })
  approvedAt?: Date | null;

  @Column({ type: 'varchar', length: 255, name: 'approved_by', nullable: true })
  approvedBy?: string | null;

  @Column({ type: 'text', name: 'rejection_reason', nullable: true })
  rejectionReason?: string | null;

  @Column({ type: 'varchar', length: 20, name: 'queue_number', nullable: true })
  queueNumber?: string | null;

  @Column({ type: 'timestamptz', name: 'called_at', nullable: true }) calledAt?: Date | null;
  @Column({ type: 'timestamptz', name: 'queue_sort_at', nullable: true }) queueSortAt?: Date | null;
  @Column({ type: 'int', name: 'postpone_count', default: 0 }) postponeCount: number;

  @Column({ type: 'varchar', length: 20, name: 'booking_pool', nullable: true })
  bookingPool?: BookingPool | null;

  @Column({ type: 'varchar', length: 20, name: 'priority_tier', nullable: true })
  priorityTier?: PriorityTier | null;

  @Column({ type: 'varchar', length: 20, name: 'booking_channel', nullable: true })
  bookingChannel?: BookingChannel | null;

  @Column({ type: 'text', name: 'fairness_override_reason', nullable: true })
  fairnessOverrideReason?: string | null;

  @Column({ type: 'boolean', name: 'is_medical_follow_up', default: false })
  isMedicalFollowUp: boolean;

  @OneToMany('EventualityExtractionDetail', 'eventuality')
  extractionDetails?: EventualityExtractionDetail[];

  @OneToOne('EventualityMedicalReport', 'eventuality')
  medicalReport?: EventualityMedicalReport | null;

  @OneToMany('EventualityMovement', 'eventuality')
  movements?: EventualityMovement[];

  @OneToMany('EventualityProviderInvoice', 'eventuality')
  providerInvoices?: EventualityProviderInvoice[];

  @OneToMany('EventualityTreatmentItem', 'eventuality')
  treatmentItems?: EventualityTreatmentItem[];

  @OneToMany('EventualityServiceRequest', 'eventuality')
  serviceRequests?: EventualityServiceRequest[];

  @OneToMany('Eventuality', 'parentEventuality') childEventualities?: Eventuality[];
  @OneToMany('EventualityInterconsultation', 'eventuality')
  interconsultations?: EventualityInterconsultation[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt?: Date | null;
}
