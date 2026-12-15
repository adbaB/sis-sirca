import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { DoctorSlotStatus } from '../../doctors/helpers/doctor-availability.helper';
import { BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';

/**
 * Parámetros de consulta para evaluar el estado de reparto justo (Fairness) de un afiliado.
 */
export class GetConsultationFairnessStatusDto {
  /** ID de la afiliación contractual (ContractPerson) */
  @IsNotEmpty({ message: 'El ID de la afiliación contractual es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la afiliación debe ser un UUID válido.' })
  readonly contractPersonId: string;
}

/**
 * Parámetros de consulta para obtener cupos elegibles según agenda médica y Fairness.
 */
export class GetConsultationAvailabilityDto {
  /** ID del médico tratante */
  @IsNotEmpty({ message: 'El ID del médico es obligatorio.' })
  @IsUUID('4', { message: 'El ID del médico debe ser un UUID válido.' })
  readonly doctorId: string;

  /** ID de la afiliación contractual (ContractPerson) */
  @IsNotEmpty({ message: 'El ID de la afiliación contractual es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la afiliación debe ser un UUID válido.' })
  readonly contractPersonId: string;

  /** Fecha de inicio (YYYY-MM-DD) */
  @IsOptional()
  @IsDateString({}, { message: 'La fecha de inicio debe tener formato ISO YYYY-MM-DD.' })
  readonly startDate?: string;

  /** Fecha de fin (YYYY-MM-DD) */
  @IsOptional()
  @IsDateString({}, { message: 'La fecha de fin debe tener formato ISO YYYY-MM-DD.' })
  readonly endDate?: string;

  /** Indica si la cita corresponde a un control médico derivado exento de Fairness */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : value,
  )
  @IsBoolean()
  readonly isMedicalFollowUp?: boolean;

  /** ID de eventualidad excluida (usado al reagendar una cita activa) */
  @IsOptional()
  @IsUUID('4', { message: 'El ID de la cita a excluir debe ser un UUID válido.' })
  readonly excludeEventualityId?: string;
}

/**
 * Estado actual de equidad/prioridad de un afiliado.
 */
export interface ConsultationFairnessStatusResponse {
  readonly contractPersonId: string;
  readonly fairnessEnabled: boolean;
  readonly priorityTier: PriorityTier;
  readonly count90d: number;
  readonly monthlyCount: number;
  readonly monthlyCap: number;
  readonly activeFutureCount: number;
  readonly maxActiveFuture: number;
  readonly horizonDays: number;
  readonly maxBookingDate: string;
  readonly canBookNow: boolean;
  readonly blockedReason: string | null;
  readonly nextOpeningDate: string | null;
}

/**
 * Slot individual con clasificación de pool y elegibilidad para el afiliado.
 */
export interface ConsultationAvailabilitySlot {
  readonly startTime: string;
  readonly endTime: string;
  readonly isoDateTime: string;
  readonly status: DoctorSlotStatus;
  readonly bookingPool: BookingPool;
  readonly eligible: boolean;
  readonly ineligibleReason?: string;
}

/**
 * Disponibilidad diaria filtrada por horizonte y pool de reparto justo.
 */
export interface ConsultationAvailabilityDay {
  readonly date: string;
  readonly dayOfWeek: number;
  readonly enabled: boolean;
  readonly withinHorizon: boolean;
  readonly eligibleCount: number;
  readonly slots: readonly ConsultationAvailabilitySlot[];
}

/**
 * Respuesta de disponibilidad elegible para agendamiento desde Backoffice o WhatsApp.
 */
export interface ConsultationAvailabilityResponse {
  readonly doctorId: string;
  readonly contractPersonId: string;
  readonly consultationDurationMinutes: number;
  readonly fairnessStatus: ConsultationFairnessStatusResponse;
  readonly eligibleSlotsCount: number;
  readonly nextOpeningDate: string | null;
  readonly days: readonly ConsultationAvailabilityDay[];
}
