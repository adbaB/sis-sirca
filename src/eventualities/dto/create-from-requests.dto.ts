import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { EventualityType } from '../entities/eventuality.entity';

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateFromRequestsDto {
  @IsNotEmpty({ message: 'Debe incluir al menos una solicitud.' })
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true, message: 'Cada ID de solicitud debe ser un UUID válido.' })
  readonly requestIds: string[];

  @IsNotEmpty({ message: 'El tipo de eventualidad a crear es obligatorio.' })
  @IsIn([EventualityType.STUDY, EventualityType.CONSULTATION, EventualityType.HOSPITALIZATION], {
    message: 'El tipo debe ser STUDY, CONSULTATION o HOSPITALIZATION.',
  })
  readonly type:
    EventualityType.STUDY | EventualityType.CONSULTATION | EventualityType.HOSPITALIZATION;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly clinicName?: string;

  @IsOptional()
  @IsUUID('4', { message: 'El ID del médico debe ser un UUID válido.' })
  readonly doctorId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'El ID del servicio médico debe ser un UUID válido.' })
  readonly medicalServiceId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true, message: 'Cada ID de servicio médico debe ser un UUID válido.' })
  readonly medicalServiceIds?: string[];

  @IsOptional()
  @IsDateString({}, { message: 'La fecha de admisión debe ser una cadena ISO 8601 válida.' })
  readonly admissionDate?: string;

  @IsOptional()
  @IsNumber({}, { message: 'El costo estimado debe ser un número.' })
  @Min(0, { message: 'El costo estimado no puede ser negativo.' })
  readonly estimatedCost?: number;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly notes?: string;

  @IsOptional()
  @IsBoolean()
  readonly overrideFrequencyLimit?: boolean;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly frequencyOverrideReason?: string;
}
