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
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Renglón individual de una transferencia entre almacenes.
 */
export class CreateInventoryTransferItemDto {
  @IsUUID('4', { message: 'El ID de variante debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del lote origen debe ser un UUID válido.' })
  readonly sourceBatchId?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad a transferir debe ser mayor que cero.' })
  readonly quantity: number;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly notes?: string;
}

/**
 * Payload para ejecutar atómicamente una transferencia de stock entre almacenes (TRF-YYYY-NNNN).
 */
export class CreateInventoryTransferDto {
  @IsUUID('4', { message: 'El almacén origen debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly sourceWarehouseId: string;

  @IsUUID('4', { message: 'El almacén destino debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly destinationWarehouseId: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(1000)
  readonly notes?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe incluir al menos un producto o insumo en la transferencia.' })
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryTransferItemDto)
  readonly items: CreateInventoryTransferItemDto[];
}
