import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Filtros paginados para auditar registros de dispensación al personal interno SIRCA.
 */
export class FindStaffDispensationsDto extends PaginationQueryDto {
  /** Filtrar por identificador del contrato interno. */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID()
  readonly contractId?: string;

  /** Filtrar por identificador del afiliado/colaborador (ContractPerson). */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID()
  readonly contractPersonId?: string;

  /** Filtrar por identificador de la eventualidad asociada. */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID()
  readonly eventualityId?: string;

  /** Filtrar por departamento del colaborador (coincidencia parcial). */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(120)
  readonly staffDepartment?: string;

  /** Fecha de inicio (YYYY-MM-DD) sobre la fecha de autorización. */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString()
  readonly dateFrom?: string;

  /** Fecha de fin (YYYY-MM-DD) sobre la fecha de autorización. */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString()
  readonly dateTo?: string;
}
