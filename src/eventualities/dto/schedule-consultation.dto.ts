import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { BookingChannel } from '../enums/consultation-fairness.enum';

export {
  CancelConsultationDto,
  FindDoctorConsultationsCalendarDto,
  RescheduleConsultationDto,
  type RescheduleConsultationOptions,
} from './consultation-lifecycle.dto';

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ScheduleConsultationDto {
  @IsNotEmpty({ message: 'El ID de la persona es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la persona debe ser un UUID válido.' })
  readonly personId: string;

  @IsNotEmpty({ message: 'El ID de la afiliación contractual es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la afiliación debe ser un UUID válido.' })
  readonly contractPersonId: string;

  @IsNotEmpty({ message: 'Debe seleccionar el médico para agendar la consulta.' })
  @IsUUID('4', { message: 'El ID del médico debe ser un UUID válido.' })
  readonly doctorId: string;

  @IsNotEmpty({ message: 'La fecha y hora de la cita son obligatorias.' })
  @IsDateString({}, { message: 'La fecha y hora de la cita deben ser ISO 8601 válidas.' })
  readonly scheduledAt: string;

  @IsOptional()
  @IsUUID('4')
  readonly medicalServiceId?: string;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly clinicName?: string;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly notes?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  readonly estimatedCost?: number;

  @IsOptional()
  @IsUUID('4')
  readonly parentEventualityId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  readonly serviceRequestIds?: string[];

  @IsOptional()
  @IsBoolean()
  readonly overrideFrequencyLimit?: boolean;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly frequencyOverrideReason?: string;

  /** Canal de origen de la reserva (WHATSAPP o BACKOFFICE) */
  @IsOptional()
  @IsEnum(BookingChannel, { message: 'El canal de reserva debe ser WHATSAPP o BACKOFFICE.' })
  readonly bookingChannel?: BookingChannel;

  /** Marca explícita de control médico exento de reglas de reparto justo */
  @IsOptional()
  @IsBoolean()
  readonly isMedicalFollowUp?: boolean;

  /** Solicitud de excepción administrativa de reparto justo (exclusivo Backoffice) */
  @IsOptional()
  @IsBoolean()
  readonly overrideFairness?: boolean;

  /** Motivo obligatorio (mín. 10 caracteres) cuando se omite el reparto justo */
  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly fairnessOverrideReason?: string;

  /** IDs de servicios médicos de estudio a crear en una eventualidad STUDY hija vinculada */
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true, message: 'Cada ID de estudio debe ser un UUID válido.' })
  readonly studyMedicalServiceIds?: string[];

  /** IDs de solicitudes pendientes de tipo estudio (LABORATORY, IMAGING, SPECIAL_STUDY) */
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true, message: 'Cada ID de solicitud de estudio debe ser un UUID válido.' })
  readonly studyServiceRequestIds?: string[];

  /** Clínica o laboratorio destino para la eventualidad hija de estudios */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(trimValue)
  readonly studyClinicName?: string;

  /** Observaciones específicas para los estudios asociados */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(trimValue)
  readonly studyNotes?: string;
}
