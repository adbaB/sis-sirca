import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { InventoryAdjustmentReasonCategory } from '../entities/inventory-adjustment-document.entity';
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Parámetros paginados y filtrables para listar documentos de ajuste de inventario.
 */
export class QueryInventoryAdjustmentsDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly warehouseId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(120)
  readonly search?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsEnum(InventoryAdjustmentReasonCategory)
  readonly reasonCategory?: InventoryAdjustmentReasonCategory;
}
