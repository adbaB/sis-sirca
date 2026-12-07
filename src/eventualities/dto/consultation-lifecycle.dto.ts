import { Transform } from 'class-transformer';
import { IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RescheduleConsultationDto {
  @IsNotEmpty({ message: 'La nueva fecha y hora de la cita son obligatorias.' })
  @IsDateString({}, { message: 'La fecha y hora deben estar en formato ISO 8601.' })
  readonly scheduledAt: string;

  @IsOptional()
  @IsUUID('4')
  readonly doctorId?: string;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly notes?: string;
}

export class CancelConsultationDto {
  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly reason?: string;
}

export class FindDoctorConsultationsCalendarDto {
  @IsOptional()
  @IsString()
  readonly startDate?: string;

  @IsOptional()
  @IsString()
  readonly endDate?: string;

  @IsOptional()
  @IsUUID('4')
  readonly doctorId?: string;
}
