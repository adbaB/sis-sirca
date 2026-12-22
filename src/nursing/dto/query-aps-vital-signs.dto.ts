import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { trimOptionalString } from '../../inventory/dto/inventory-dto-transforms';

export class QueryApsVitalSignsDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimOptionalString(value))
  @IsString()
  @MaxLength(120)
  readonly search?: string;
}
