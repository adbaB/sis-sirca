import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { EventualityType } from '../enums/eventuality.enum';

export class FindFixedChargesDto {
  @IsOptional()
  @IsEnum(EventualityType)
  readonly eventualityType?: EventualityType;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  })
  @IsBoolean()
  readonly includeInactive?: boolean;
}
