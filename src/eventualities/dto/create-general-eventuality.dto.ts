import { Transform } from 'class-transformer';
import {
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

export class CreateGeneralEventualityDto {
  @IsNotEmpty({ message: 'El ID de la persona es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la persona debe ser un UUID válido.' })
  readonly personId: string;

  @IsNotEmpty({ message: 'El ID de la afiliación contractual es obligatorio.' })
  @IsUUID('4', { message: 'El ID de la afiliación debe ser un UUID válido.' })
  readonly contractPersonId: string;

  @IsNotEmpty({ message: 'El tipo de eventualidad es obligatorio.' })
  @IsIn(
    [
      EventualityType.EMERGENCY,
      EventualityType.HOSPITALIZATION,
      EventualityType.APS,
      EventualityType.CONSULTATION,
      EventualityType.STUDY,
    ],
    { message: 'Tipo de eventualidad no válido.' },
  )
  readonly type: EventualityType;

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
  @IsUUID('4', { message: 'El ID de la eventualidad padre debe ser un UUID válido.' })
  readonly parentEventualityId?: string;

  @IsOptional()
  @IsBoolean()
  readonly overrideFrequencyLimit?: boolean;

  @IsOptional()
  @IsString()
  @Transform(trimValue)
  readonly frequencyOverrideReason?: string;
}
