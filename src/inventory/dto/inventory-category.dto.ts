import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { InventoryCategoryScope } from '../entities/inventory-category.entity';
import { trimString, trimUpperOptional } from './inventory-dto-transforms';

export class CreateInventoryCategoryDto {
  @IsOptional()
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @MaxLength(50)
  readonly code?: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la categoría es obligatorio.' })
  @MaxLength(255)
  readonly name: string;

  @IsOptional()
  @IsEnum(InventoryCategoryScope)
  readonly typeScope?: InventoryCategoryScope = InventoryCategoryScope.AMBOS;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly description?: string;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean = true;
}

export class UpdateInventoryCategoryDto {
  @IsOptional()
  @Transform(({ value }) => trimUpperOptional(value))
  @IsString()
  @IsNotEmpty({ message: 'El código de categoría no puede estar vacío.' })
  @MaxLength(50)
  readonly code?: string;

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la categoría no puede estar vacío.' })
  @MaxLength(255)
  readonly name?: string;

  @IsOptional()
  @IsEnum(InventoryCategoryScope)
  readonly typeScope?: InventoryCategoryScope;

  @IsOptional()
  @ValidateIf((_, value: unknown) => value !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly description?: string | null;

  @IsOptional()
  @IsBoolean()
  readonly isActive?: boolean;
}
