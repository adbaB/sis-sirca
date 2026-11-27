import { Transform } from 'class-transformer';
import { IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateActiveIngredientDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del principio activo es obligatorio.' })
  @MaxLength(150)
  readonly name: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  readonly aliases?: string[] = [];

  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(100)
  readonly therapeuticGroup?: string;

  @IsOptional()
  @IsBoolean()
  readonly forceCreate?: boolean = false;
}
