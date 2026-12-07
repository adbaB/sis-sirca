import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { HealthCategory } from '../../contracts/entities/health-declaration.entity';
import { MedicalServiceType } from '../enums/medical-service-type.enum';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateMedicalServiceDto {
  /** Código único del servicio médico */
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  readonly code: string;

  /** Nombre descriptivo del servicio médico */
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  readonly name: string;

  /** Descripción opcional del servicio médico */
  @Transform(trimString)
  @IsString()
  @IsOptional()
  readonly description?: string;

  /** Tipo operativo de servicio médico */
  @IsOptional()
  @IsEnum(MedicalServiceType)
  readonly serviceType?: MedicalServiceType;

  /** ID de la categoría de servicio asociada */
  @IsUUID()
  @IsNotEmpty()
  readonly categoryId: string;

  /** Categorías de salud vinculadas para sugerencia de exclusiones */
  @IsArray()
  @IsEnum(HealthCategory, { each: true })
  @IsOptional()
  readonly linkedHealthCategories?: HealthCategory[] = [];

  /** Costo base del servicio en USD */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly cost?: number = 0;

  /** Precio de venta baremo opcional en USD */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  readonly salePrice?: number | null;

  /** Indica si el servicio está activo en catálogo */
  @IsBoolean()
  @IsOptional()
  readonly isActive?: boolean = true;
}
