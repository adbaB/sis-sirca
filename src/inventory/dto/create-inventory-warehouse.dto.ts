import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimOptionalString, trimString } from './inventory-dto-transforms';

/**
 * Payload para registrar un nuevo almacén de inventario médico.
 */
export class CreateInventoryWarehouseDto {
  @Transform(({ value }) => {
    const trimmed = trimString(value);
    return typeof trimmed === 'string' ? trimmed.toUpperCase() : trimmed;
  })
  @IsString()
  @IsNotEmpty({ message: 'El código del almacén es obligatorio.' })
  @MaxLength(40)
  readonly code: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del almacén es obligatorio.' })
  @MaxLength(120)
  readonly name: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly description?: string;

  @IsOptional()
  @IsBoolean()
  readonly isDefault?: boolean = false;

  @IsOptional()
  @IsBoolean()
  readonly allowsDispatch?: boolean = false;

  @IsOptional()
  @IsBoolean()
  readonly allowsTreatmentApplication?: boolean = false;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean = true;
}
