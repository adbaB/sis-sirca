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
import type { Eventuality } from '../../eventualities/entities/eventuality.entity';
import type { User } from '../../users/entities/user.entity';

@Entity('eventuality_vital_signs')
@Index('IDX_eventuality_vital_signs_eventuality_id', ['eventualityId'])
@Index('IDX_eventuality_vital_signs_recorded_by_id', ['recordedById'])
@Index('IDX_eventuality_vital_signs_recorded_at', ['recordedAt'])
@Check(
  'CHK_evs_systolic_bp',
  '"systolic_bp" IS NULL OR ("systolic_bp" >= 40 AND "systolic_bp" <= 300)',
)
@Check(
  'CHK_evs_diastolic_bp',
  '"diastolic_bp" IS NULL OR ("diastolic_bp" >= 20 AND "diastolic_bp" <= 200)',
)
@Check('CHK_evs_heart_rate', '"heart_rate" IS NULL OR ("heart_rate" >= 20 AND "heart_rate" <= 250)')
@Check(
  'CHK_evs_respiratory_rate',
  '"respiratory_rate" IS NULL OR ("respiratory_rate" >= 4 AND "respiratory_rate" <= 80)',
)
@Check(
  'CHK_evs_temperature_c',
  '"temperature_c" IS NULL OR ("temperature_c" >= 30 AND "temperature_c" <= 45)',
)
@Check(
  'CHK_evs_oxygen_saturation',
  '"oxygen_saturation" IS NULL OR ("oxygen_saturation" >= 50 AND "oxygen_saturation" <= 100)',
)
@Check('CHK_evs_weight_kg', '"weight_kg" IS NULL OR ("weight_kg" > 0 AND "weight_kg" <= 500)')
@Check('CHK_evs_height_cm', '"height_cm" IS NULL OR ("height_cm" > 0 AND "height_cm" <= 300)')
@Check('CHK_evs_bmi', '"bmi" IS NULL OR ("bmi" > 0 AND "bmi" <= 150)')
@Check(
  'CHK_evs_blood_glucose',
  '"blood_glucose" IS NULL OR ("blood_glucose" >= 20 AND "blood_glucose" <= 1000)',
)
export class EventualityVitalSigns {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'eventuality_id' })
  eventualityId: string;

  @ManyToOne('Eventuality', { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'eventuality_id',
    foreignKeyConstraintName: 'FK_eventuality_vital_signs_eventuality',
  })
  eventuality?: Eventuality;

  @Column({ type: 'uuid', name: 'recorded_by_id' })
  recordedById: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'recorded_by_id',
    foreignKeyConstraintName: 'FK_eventuality_vital_signs_recorded_by',
  })
  recordedBy?: User;

  @Column({ type: 'smallint', nullable: true, name: 'systolic_bp' })
  systolicBp?: number | null;

  @Column({ type: 'smallint', nullable: true, name: 'diastolic_bp' })
  diastolicBp?: number | null;

  @Column({ type: 'smallint', nullable: true, name: 'heart_rate' })
  heartRate?: number | null;

  @Column({ type: 'smallint', nullable: true, name: 'respiratory_rate' })
  respiratoryRate?: number | null;

  @Column({
    type: 'decimal',
    precision: 4,
    scale: 1,
    nullable: true,
    name: 'temperature_c',
    transformer: nullableDecimalTransformer,
  })
  temperatureC?: number | null;

  @Column({ type: 'smallint', nullable: true, name: 'oxygen_saturation' })
  oxygenSaturation?: number | null;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    nullable: true,
    name: 'weight_kg',
    transformer: nullableDecimalTransformer,
  })
  weightKg?: number | null;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 1,
    nullable: true,
    name: 'height_cm',
    transformer: nullableDecimalTransformer,
  })
  heightCm?: number | null;

  @Column({
    type: 'decimal',
    precision: 4,
    scale: 1,
    nullable: true,
    name: 'bmi',
    transformer: nullableDecimalTransformer,
  })
  bmi?: number | null;

  @Column({ type: 'smallint', nullable: true, name: 'blood_glucose' })
  bloodGlucose?: number | null;

  @Column({ type: 'text', nullable: true, name: 'notes' })
  notes?: string | null;

  @Column({ type: 'timestamptz', name: 'recorded_at', default: () => 'now()' })
  recordedAt: Date;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
