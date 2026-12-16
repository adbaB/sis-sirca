import { Transform } from 'class-transformer';
import { IsOptional, Matches } from 'class-validator';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class GetAuditLogsSummaryDto {
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha "from" debe tener formato YYYY-MM-DD.' })
  readonly from?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha "to" debe tener formato YYYY-MM-DD.' })
  readonly to?: string;
}
