import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { parseStatusListQuery } from '../helpers/eventuality-query.helper';

export class FindEventualitiesDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(EventualityType)
  readonly type?: EventualityType;

  @IsOptional()
  @IsEnum(EventualityStatus)
  readonly status?: EventualityStatus;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseStatusListQuery(value))
  @IsArray()
  @IsEnum(EventualityStatus, { each: true })
  readonly statuses?: EventualityStatus[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseStatusListQuery(value))
  @IsArray()
  @IsEnum(EventualityStatus, { each: true })
  readonly excludeStatuses?: EventualityStatus[];

  @IsOptional()
  @IsUUID()
  readonly personId?: string;

  @IsOptional()
  @IsUUID()
  readonly contractId?: string;

  @IsOptional()
  @IsString()
  readonly claimNumber?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  readonly search?: string;
}
