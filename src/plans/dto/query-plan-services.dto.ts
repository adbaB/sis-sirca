import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { MedicalServiceType } from '../enums/medical-service-type.enum';

const normalizeOptionalString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class QueryPlanServicesDto {
  /** Agrupa los servicios por categoría cuando es true */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      if (trimmed === 'true' || trimmed === '1') return true;
      if (trimmed === 'false' || trimmed === '0') return false;
      return trimmed;
    }
    return value;
  })
  @IsBoolean()
  readonly grouped?: boolean = false;

  /** Búsqueda parcial por nombre o código del servicio */
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsString()
  @MaxLength(100)
  readonly search?: string;

  /** Filtro por tipo operativo de servicio médico */
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsEnum(MedicalServiceType)
  readonly serviceType?: MedicalServiceType;

  /** Filtro por ID de categoría de servicio */
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsUUID('4')
  readonly categoryId?: string;
}
