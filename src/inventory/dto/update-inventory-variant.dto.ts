import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IngredientConcentrationInputDto } from './ingredient-concentration.dto';
import { trimString, trimUpper, trimUpperOptional } from './inventory-dto-transforms';

export class UpdateInventoryVariantDto {
  @IsOptional()
  @Transform(({ value }) => trimUpper(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  readonly sku?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(80)
  readonly alternativeCode?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly barcode?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly sanitaryRegistry?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  readonly concentration?: string | null;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngredientConcentrationInputDto)
  readonly ingredientConcentrations?: IngredientConcentrationInputDto[] | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly presentation?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly administrationRoute?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly sizeOrGauge?: string | null;
  @IsOptional()
  @Transform(({ value }) => trimUpper(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  readonly unitOfMeasure?: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  readonly unitsPerBox?: number;
  @IsOptional()
  @IsBoolean()
  readonly isMeasurable?: boolean;
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  readonly contentPerUnit?: number | null;
  @IsOptional()
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @MaxLength(30)
  readonly usageUnit?: string | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  readonly defaultUsageQuantity?: number | null;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(120)
  readonly storageLocation?: string | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly unitCost?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly unitCostBs?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly boxCost?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly salePrice?: number | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly salePriceBs?: number | null;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  readonly exchangeRate?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly minStock?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly maxStock?: number | null;
  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean;
}
