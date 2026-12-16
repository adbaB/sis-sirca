import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Parámetros paginados y filtrables para consultar transferencias entre almacenes.
 */
export class QueryInventoryTransfersDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly sourceWarehouseId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4')
  readonly destinationWarehouseId?: string;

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
