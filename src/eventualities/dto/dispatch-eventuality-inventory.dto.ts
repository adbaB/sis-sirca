import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { StaffDispensationMetadataDto } from '../../inventory/dto/staff-dispensation-metadata.dto';

const trimString = (value: unknown): unknown => (typeof value === 'string' ? value.trim() : value);

const trimOptionalString = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/**
 * Renglón individual de despacho desde inventario SIRCA hacia una eventualidad.
 */
export class DispatchEventualityInventoryItemDto {
  @IsUUID('4', { message: 'El ID de variante debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad a despachar debe ser mayor que cero.' })
  readonly quantity: number;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del lote debe ser un UUID válido.' })
  readonly batchId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly notes?: string;
}

/**
 * Payload para despachar medicamentos o materiales desde el inventario SIRCA hacia una eventualidad.
 */
export class DispatchEventualityInventoryDto {
  /** Almacén origen del despacho (debe tener allowsDispatch=true). */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe incluir al menos un insumo o medicamento para despachar.' })
  @ValidateNested({ each: true })
  @Type(() => DispatchEventualityInventoryItemDto)
  readonly items: DispatchEventualityInventoryItemDto[];

  /** Metadatos obligatorios cuando la eventualidad pertenece a personal interno SIRCA. */
  @IsOptional()
  @ValidateNested()
  @Type(() => StaffDispensationMetadataDto)
  readonly staffDispensation?: StaffDispensationMetadataDto;
}

/**
 * Payload para registrar una devolución parcial o total desde una eventualidad hacia inventario SIRCA.
 */
export class ReturnEventualityInventoryDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad a devolver debe ser mayor que cero.' })
  readonly quantity: number;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El motivo de devolución es obligatorio.' })
  @MaxLength(500)
  readonly reason: string;
}
