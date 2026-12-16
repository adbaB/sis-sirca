import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Parámetros paginados y filtrables para el historial de movimientos (Kardex).
 */
export class QueryInventoryMovementsDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly variantId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly productId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly batchId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly warehouseId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsEnum(InventoryMovementType)
  readonly movementType?: InventoryMovementType;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly eventualityId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString()
  readonly dateFrom?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString()
  readonly dateTo?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(120)
  readonly search?: string;
}
