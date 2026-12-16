import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { AuditActorType, AuditStatus } from '../interfaces/audit-log.interface';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class FindAuditLogsDto extends PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  override limit?: number = 25;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha "from" debe tener formato YYYY-MM-DD.' })
  readonly from?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha "to" debe tener formato YYYY-MM-DD.' })
  readonly to?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(50)
  readonly module?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(80)
  readonly action?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsIn(['SUCCESS', 'FAILURE'])
  readonly status?: AuditStatus;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsIn(['USER', 'CHATBOT', 'SYSTEM', 'ANONYMOUS'])
  readonly actorType?: AuditActorType;

  @IsOptional()
  @IsUUID()
  readonly actorUserId?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(60)
  readonly entityType?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(120)
  readonly entityId?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly search?: string;
}
