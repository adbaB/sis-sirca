import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { trimOptionalString } from '../../inventory/dto/inventory-dto-transforms';
import { TreatmentApplicationOrderStatus } from '../entities/treatment-application-order.entity';

/**
 * Parámetros paginados y filtrables para consultar la cola de órdenes de enfermería.
 */
export class QueryNursingOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsEnum(TreatmentApplicationOrderStatus, {
    message: 'El estado debe ser PENDING, IN_PROGRESS, APPLIED o CANCELLED.',
  })
  readonly status?: TreatmentApplicationOrderStatus;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID de eventualidad debe ser un UUID válido.' })
  readonly eventualityId?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(120)
  readonly search?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString({}, { message: 'dateFrom debe tener formato ISO YYYY-MM-DD.' })
  readonly dateFrom?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsDateString({}, { message: 'dateTo debe tener formato ISO YYYY-MM-DD.' })
  readonly dateTo?: string;
}
