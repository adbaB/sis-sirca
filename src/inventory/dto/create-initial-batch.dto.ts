import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { trimString } from './inventory-dto-transforms';

export class InitialBatchInputDto {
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
  @Min(0.001, { message: 'La cantidad del lote inicial debe ser mayor que cero.' })
  readonly quantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.001)
  readonly boxesCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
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
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;
}
