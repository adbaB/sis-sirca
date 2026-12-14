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
import type { Doctor } from '../../doctors/entities/doctor.entity';
import type { Eventuality } from './eventuality.entity';
import type { EventualityServiceRequest } from './eventuality-service-request.entity';

export enum InterconsultationStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

const fk = (name: string, foreignKeyConstraintName: string) => ({
  name,
  foreignKeyConstraintName,
});

@Entity('eventuality_interconsultations')
@Index('IDX_ev_interconsult_assigned_status', ['assignedDoctorId', 'status', 'createdAt'])
@Check(
  'CHK_ev_interconsult_status',
  `"status" IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
)
@Check('CHK_ev_interconsult_reason', `char_length(trim("reason")) >= 3`)
export class EventualityInterconsultation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_ev_interconsult_eventuality_id')
  @Column({ type: 'uuid', name: 'eventuality_id' })
  eventualityId: string;

  @ManyToOne('Eventuality', { onDelete: 'CASCADE' })
  @JoinColumn(fk('eventuality_id', 'FK_ev_interconsult_eventuality'))
  eventuality?: Eventuality;

  @Index('IDX_ev_interconsult_service_request_id')
  @Column({ type: 'uuid', name: 'service_request_id', nullable: true })
  serviceRequestId?: string | null;

  @ManyToOne('EventualityServiceRequest', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn(fk('service_request_id', 'FK_ev_interconsult_service_request'))
  serviceRequest?: EventualityServiceRequest | null;

  @Index('IDX_ev_interconsult_requesting_doctor_id')
  @Column({ type: 'uuid', name: 'requesting_doctor_id', nullable: true })
  requestingDoctorId?: string | null;

  @ManyToOne('Doctor', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn(fk('requesting_doctor_id', 'FK_ev_interconsult_requesting_doctor'))
  requestingDoctor?: Doctor | null;

  @Index('IDX_ev_interconsult_assigned_doctor_id')
  @Column({ type: 'uuid', name: 'assigned_doctor_id' })
  assignedDoctorId: string;

  @ManyToOne('Doctor', { onDelete: 'RESTRICT' })
  @JoinColumn(fk('assigned_doctor_id', 'FK_ev_interconsult_assigned_doctor'))
  assignedDoctor?: Doctor;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'varchar', length: 20, default: InterconsultationStatus.PENDING })
  status: InterconsultationStatus;

  @Column({ type: 'boolean', name: 'is_discharge_report', default: false })
  isDischargeReport: boolean;

  @Column({ type: 'varchar', length: 15, name: 'primary_cie10_code', nullable: true })
  primaryCie10Code?: string | null;

  @Column({ type: 'jsonb', name: 'secondary_cie10_codes', default: '[]' })
  secondaryCie10Codes?: Array<{ code: string; description: string }>;

  @Column({ type: 'text', name: 'reason_for_consultation', nullable: true })
  reasonForConsultation?: string | null;

  @Column({ type: 'text', name: 'current_illness', nullable: true })
  currentIllness?: string | null;

  @Column({ type: 'text', name: 'physical_exam', nullable: true })
  physicalExam?: string | null;

  @Column({ type: 'text', name: 'medical_report', nullable: true })
  medicalReport?: string | null;

  @Column({ type: 'text', name: 'admission_diagnosis', nullable: true })
  admissionDiagnosis?: string | null;

  @Column({ type: 'text', name: 'discharge_diagnosis', nullable: true })
  dischargeDiagnosis?: string | null;

  @Column({ type: 'text', name: 'general_treatment_notes', nullable: true })
  generalTreatmentNotes?: string | null;

  @Column({ type: 'text', name: 'doctor_full_name', nullable: true })
  doctorFullName?: string | null;

  @Column({ type: 'varchar', length: 50, name: 'doctor_identity_card', nullable: true })
  doctorIdentityCard?: string | null;

  @Column({ type: 'varchar', length: 100, name: 'doctor_ms', nullable: true })
  doctorMs?: string | null;

  @Column({ type: 'varchar', length: 100, name: 'doctor_comezu', nullable: true })
  doctorComezu?: string | null;

  @Column({ type: 'text', name: 'doctor_specialty', nullable: true })
  doctorSpecialty?: string | null;

  @Column({ type: 'timestamptz', name: 'started_at', nullable: true })
  startedAt?: Date | null;

  @Column({ type: 'timestamptz', name: 'signed_at', nullable: true })
  signedAt?: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
