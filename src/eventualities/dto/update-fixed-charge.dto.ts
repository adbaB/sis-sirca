import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { ConsumptionCategory } from '../entities/eventuality-extraction-detail.entity';
import { EventualityType } from '../enums/eventuality.enum';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateFixedChargeDto {
  @IsOptional()
  @IsEnum(EventualityType)
  readonly eventualityType?: EventualityType;

  @IsOptional()
  @IsUUID('4')
  readonly medicalServiceId?: string;

  @IsOptional()
  @IsEnum(ConsumptionCategory)
  readonly category?: ConsumptionCategory;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(trimString)
  readonly itemName?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  readonly quantity?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  readonly unitCost?: number;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  readonly sortOrder?: number;
}
