import { Transform, Type } from 'class-transformer';
import { IsNumber, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { trimString } from './inventory-dto-transforms';

export class UpdateBatchQuantityDto {
  @Type(() => Number)
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad disponible debe tener hasta 3 decimales.' },
  )
  @Min(0, { message: 'La cantidad disponible no puede ser negativa.' })
  readonly newAvailableQuantity: number;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(3, { message: 'Debe indicar el motivo del ajuste (mínimo 3 caracteres).' })
  @MaxLength(300)
  readonly reason: string;
}
