import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { trimOptionalString } from '../../inventory/dto/inventory-dto-transforms';

const toOptionalNumber = ({ value }: { value: unknown }): unknown => {
  if (value === '' || value === null || value === undefined) return undefined;
  return value;
};

/**
 * Payload para registrar una toma cronológica de signos vitales de un paciente APS.
 */
export class CreateVitalSignsDto {
  @IsUUID('4', { message: 'El ID de la eventualidad debe ser un UUID válido.' })
  readonly eventualityId: string;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La presión sistólica debe ser un número entero.' })
  @Min(40, { message: 'La presión sistólica mínima es 40 mmHg.' })
  @Max(300, { message: 'La presión sistólica máxima es 300 mmHg.' })
  readonly systolicBp?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La presión diastólica debe ser un número entero.' })
  @Min(20, { message: 'La presión diastólica mínima es 20 mmHg.' })
  @Max(200, { message: 'La presión diastólica máxima es 200 mmHg.' })
  readonly diastolicBp?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La frecuencia cardíaca debe ser un número entero.' })
  @Min(20, { message: 'La frecuencia cardíaca mínima es 20 lpm.' })
  @Max(250, { message: 'La frecuencia cardíaca máxima es 250 lpm.' })
  readonly heartRate?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La frecuencia respiratoria debe ser un número entero.' })
  @Min(4, { message: 'La frecuencia respiratoria mínima es 4 rpm.' })
  @Max(80, { message: 'La frecuencia respiratoria máxima es 80 rpm.' })
  readonly respiratoryRate?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 1 },
    { message: 'La temperatura debe tener como máximo 1 decimal.' },
  )
  @Min(30, { message: 'La temperatura mínima es 30 °C.' })
  @Max(45, { message: 'La temperatura máxima es 45 °C.' })
  readonly temperatureC?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La saturación de oxígeno debe ser un número entero.' })
  @Min(50, { message: 'La saturación de oxígeno mínima es 50%.' })
  @Max(100, { message: 'La saturación de oxígeno máxima es 100%.' })
  readonly oxygenSaturation?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El peso debe tener como máximo 2 decimales.' })
  @Min(0.5, { message: 'El peso mínimo es 0.5 kg.' })
  @Max(500, { message: 'El peso máximo es 500 kg.' })
  readonly weightKg?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 1 }, { message: 'La talla debe tener como máximo 1 decimal.' })
  @Min(20, { message: 'La talla mínima es 20 cm.' })
  @Max(300, { message: 'La talla máxima es 300 cm.' })
  readonly heightCm?: number;

  @IsOptional()
  @Transform(toOptionalNumber)
  @Type(() => Number)
  @IsInt({ message: 'La glicemia debe ser un número entero.' })
  @Min(20, { message: 'La glicemia mínima es 20 mg/dL.' })
  @Max(1000, { message: 'La glicemia máxima es 1000 mg/dL.' })
  readonly bloodGlucose?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptionalString(value))
  @IsString()
  @MaxLength(1000, { message: 'Las observaciones no pueden exceder 1000 caracteres.' })
  readonly notes?: string;
}
