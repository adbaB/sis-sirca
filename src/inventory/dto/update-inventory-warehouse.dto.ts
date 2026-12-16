import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimOptionalString, trimString } from './inventory-dto-transforms';

/**
 * Payload para actualizar propiedades o banderas operativas de un almacén.
 */
export class UpdateInventoryWarehouseDto {
  @IsOptional()
  @Transform(({ value }) => {
    const trimmed = trimString(value);
    return typeof trimmed === 'string' ? trimmed.toUpperCase() : trimmed;
  })
  @IsString()
  @IsNotEmpty({ message: 'El código del almacén no puede estar vacío.' })
  @MaxLength(40)
  readonly code?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del almacén no puede estar vacío.' })
  @MaxLength(120)
  readonly name?: string;

  @IsOptional()
  @Transform(({ value }) => (value === null ? null : trimOptionalString(value)))
  @IsString()
  @MaxLength(500)
  readonly description?: string | null;

  @IsOptional()
  @IsBoolean()
  readonly isDefault?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly allowsDispatch?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly allowsTreatmentApplication?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean;
}
