import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { InventoryAdjustmentReasonCategory } from '../entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { trimOptionalString, trimString } from './inventory-dto-transforms';

/**
 * Renglón individual de un documento de ajuste de inventario (conteo físico vs teórico).
 */
export class CreateInventoryAdjustmentItemDto {
  @IsUUID('4', { message: 'El ID de variante debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del lote debe ser un UUID válido.' })
  readonly batchId?: string;

  @IsEnum(InventoryAdjustmentDirection, {
    message: 'La dirección del ajuste debe ser POSITIVE o NEGATIVE.',
  })
  readonly direction: InventoryAdjustmentDirection;

  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'El conteo físico no puede ser negativo.' })
  readonly physicalStock: number;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly notes?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(80)
  readonly newBatchNumber?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString({}, { message: 'La fecha de vencimiento debe tener formato YYYY-MM-DD.' })
  readonly expirationDate?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(150)
  readonly commercialBrand?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'El costo unitario no puede ser negativo.' })
  readonly unitCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0, { message: 'El costo unitario en Bolívares no puede ser negativo.' })
  readonly unitCostBs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  readonly exchangeRate?: number;
}

/**
 * Payload para emitir y aplicar atómicamente un Documento de Ajuste de Inventario (AJU-YYYY-NNNN).
 */
export class CreateInventoryAdjustmentDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;

  @IsEnum(InventoryAdjustmentReasonCategory, {
    message: 'La categoría de motivo del ajuste no es válida.',
  })
  readonly reasonCategory: InventoryAdjustmentReasonCategory;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'La justificación global del ajuste es obligatoria.' })
  @MaxLength(1000)
  readonly reasonNotes: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe incluir al menos un renglón en el documento de ajuste.' })
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryAdjustmentItemDto)
  readonly items: CreateInventoryAdjustmentItemDto[];
}
