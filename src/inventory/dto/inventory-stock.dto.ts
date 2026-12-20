import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { trimString } from './inventory-dto-transforms';
import { StaffDispensationMetadataDto } from './staff-dispensation-metadata.dto';

export class RegisterBatchEntryDto {
  @IsUUID('4', { message: 'El ID de variante debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;
  @IsOptional()
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El número de lote es obligatorio.' })
  @MaxLength(80)
  readonly batchNumber: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  readonly commercialBrand?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  readonly manufacturer?: string;
  @IsOptional()
  @IsDateString({}, { message: 'La fecha de vencimiento debe tener formato YYYY-MM-DD.' })
  readonly expirationDate?: string;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.001, { message: 'La cantidad ingresada debe ser mayor que cero.' })
  readonly quantity?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.001, { message: 'La cantidad de cajas debe ser mayor que cero.' })
  readonly boxesCount?: number;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Las unidades por caja deben ser al menos 1.' })
  readonly unitsPerBox?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly costPerBox?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly unitCost?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly unitCostBs?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly costPerBoxBs?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  readonly exchangeRate?: number;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(200)
  readonly supplierName?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly invoiceReference?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly notes?: string;
}

export const ALLOWED_EXIT_MOVEMENT_TYPES = [
  InventoryMovementType.EXIT_NURSING_APPLICATION,
  InventoryMovementType.EXIT_DISPENSATION,
  InventoryMovementType.EXIT_EVENTUALITY,
  InventoryMovementType.EXIT_ADJUSTMENT,
  InventoryMovementType.EXIT_EXPIRED,
] as const;

export class RegisterStockExitDto {
  @IsUUID('4', { message: 'El ID de variante debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;
  @IsOptional()
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;
  @IsOptional()
  @IsUUID('4', { message: 'El ID del lote debe ser un UUID válido.' })
  readonly batchId?: string;
  @IsIn(ALLOWED_EXIT_MOVEMENT_TYPES, {
    message: 'El tipo de salida debe ser un movimiento de egreso válido.',
  })
  readonly movementType: InventoryMovementType;
  @Type(() => Number)
  @IsNumber()
  @Min(0.001, { message: 'La cantidad a descontar debe ser mayor que cero.' })
  readonly quantity: number;
  @IsOptional()
  @IsUUID('4')
  readonly eventualityId?: string;

  /** Afiliado receptor de la salida directa cuando aplica validación de personal interno SIRCA. */
  @IsOptional()
  @IsUUID()
  readonly contractPersonId?: string;

  /** Metadatos obligatorios cuando el receptor pertenece a un contrato de personal interno SIRCA. */
  @IsOptional()
  @ValidateNested()
  @Type(() => StaffDispensationMetadataDto)
  readonly staffDispensation?: StaffDispensationMetadataDto;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El motivo o nota del egreso es obligatorio.' })
  readonly reasonOrNotes: string;
}
