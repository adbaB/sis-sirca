import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from './inventory-dto-transforms';

export class IngredientConcentrationInputDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del principio activo es obligatorio.' })
  @MaxLength(150)
  readonly ingredient: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'La concentración/gramaje del componente es obligatoria.' })
  @MaxLength(80)
  readonly amount: string;
}
