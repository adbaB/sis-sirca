import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ConsumptionCategory,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateExtractionItemDto {
  @IsOptional()
  @IsUUID()
  readonly id?: string;

  @IsString()
  @Transform(trimValue)
  readonly itemName: string;

  @IsNumber()
  @Min(0.001)
  readonly quantity: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  readonly unitCost?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @Min(0)
  readonly unitCostBs?: number | null;

  @IsEnum(ConsumptionCategory)
  readonly category: ConsumptionCategory;

  @IsOptional()
  @IsEnum(ExtractionStatus)
  readonly status?: ExtractionStatus;

  @IsOptional()
  @IsEnum(ExtractionSourceType)
  readonly sourceType?: ExtractionSourceType;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsDateString()
  @Transform(({ value }: { value: unknown }) => (value === '' ? null : trimValue({ value })))
  readonly cutoffDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @Transform(trimValue)
  readonly sourceFileUrl?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID('4')
  @Transform(({ value }: { value: unknown }) => (value === '' ? null : value))
  readonly medicalServiceId?: string | null;
}

export class UpdateExtractionDetailsDto {
  @IsOptional()
  @IsDateString()
  readonly exchangeRateDate?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateExtractionItemDto)
  readonly items: UpdateExtractionItemDto[];
}

export class RecalculateConsumptionRateDto {
  @IsDateString()
  readonly exchangeRateDate: string;
}
