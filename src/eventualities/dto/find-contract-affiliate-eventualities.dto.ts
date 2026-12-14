import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';

export const AFFILIATE_EVENTUALITY_SCOPES = ['all', 'active', 'closed', 'cancelled'] as const;
export type AffiliateEventualityScope = (typeof AFFILIATE_EVENTUALITY_SCOPES)[number];

export class FindContractAffiliateEventualitiesDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  readonly coveragePeriodId?: string;

  @IsOptional()
  @IsEnum(EventualityType)
  readonly type?: EventualityType;

  @IsOptional()
  @IsEnum(EventualityStatus)
  readonly status?: EventualityStatus;

  @IsOptional()
  @IsIn(AFFILIATE_EVENTUALITY_SCOPES)
  readonly scope?: AffiliateEventualityScope;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  readonly search?: string;
}
