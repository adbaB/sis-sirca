import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { InitialBatchInputDto } from './create-initial-batch.dto';
import { CreateInventoryVariantInputDto } from './create-inventory-variant.dto';
import { IngredientConcentrationInputDto } from './ingredient-concentration.dto';
import { trimString, trimUpperOptional } from './inventory-dto-transforms';

export { CreateInventoryVariantInputDto, IngredientConcentrationInputDto, InitialBatchInputDto };

export class CreateInventoryProductDto {
  @IsOptional()
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @MaxLength(50)
  readonly code?: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del producto es obligatorio.' })
  @MaxLength(255)
  readonly name: string;

  @IsEnum(InventoryProductType, { message: 'El tipo debe ser MEDICAMENTO o MATERIAL_MEDICO.' })
  readonly productType: InventoryProductType;

  @IsUUID('4', { message: 'La categoría debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly categoryId: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  readonly activeIngredients?: string[] = [];

  @IsOptional()
  @IsBoolean()
  readonly requiresPrescription?: boolean = false;

  @IsOptional()
  @IsBoolean()
  readonly isSterile?: boolean = false;

  @IsOptional()
  @IsBoolean()
  readonly isDisposable?: boolean = true;

  @IsOptional()
  @IsBoolean()
  readonly isCoveredByPolicy?: boolean = true;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly description?: string;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean = true;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe registrar al menos una variante o presentación.' })
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryVariantInputDto)
  readonly variants: CreateInventoryVariantInputDto[];
}
