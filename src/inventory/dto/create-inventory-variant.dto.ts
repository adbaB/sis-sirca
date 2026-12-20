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
import { InitialBatchInputDto } from './create-initial-batch.dto';
import { IngredientConcentrationInputDto } from './ingredient-concentration.dto';
import { trimString, trimUpperOptional } from './inventory-dto-transforms';

export class CreateInventoryVariantInputDto {
  @IsOptional()
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @MaxLength(60)
  readonly sku?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(80)
  readonly alternativeCode?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly barcode?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly sanitaryRegistry?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  readonly concentration?: string;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngredientConcentrationInputDto)
  readonly ingredientConcentrations?: IngredientConcentrationInputDto[];
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly presentation?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly administrationRoute?: string;
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly sizeOrGauge?: string;
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @IsNotEmpty({ message: 'La unidad mínima de medida es obligatoria.' })
  @MaxLength(40)
  readonly unitOfMeasure: string;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  readonly unitsPerBox?: number = 1;
  @IsOptional()
  @IsBoolean()
  readonly isMeasurable?: boolean = false;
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
  readonly storageLocation?: string;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly unitCost?: number = 0;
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
  readonly minStock?: number = 0;
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly maxStock?: number | null;
  @IsOptional()
  @ValidateNested()
  @Type(() => InitialBatchInputDto)
  readonly initialBatch?: InitialBatchInputDto;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InitialBatchInputDto)
  readonly initialBatches?: InitialBatchInputDto[];
}
