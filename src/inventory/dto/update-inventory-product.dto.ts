import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { trimString, trimUpper } from './inventory-dto-transforms';

export class UpdateInventoryProductDto {
  @IsOptional()
  @Transform(({ value }) => trimUpper(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  readonly code?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  readonly name?: string;

  @IsOptional()
  @IsEnum(InventoryProductType)
  readonly productType?: InventoryProductType;

  @IsOptional()
  @IsUUID('4')
  readonly categoryId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  readonly activeIngredients?: string[];

  @IsOptional()
  @IsBoolean()
  readonly requiresPrescription?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly isSterile?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly isDisposable?: boolean;

  @IsOptional()
  @IsBoolean()
  readonly isCoveredByPolicy?: boolean;

  @IsOptional()
  @ValidateIf((_, value: unknown) => value !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly description?: string | null;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean;
}
