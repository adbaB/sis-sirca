import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { MedicalServiceType } from '../../plans/enums/medical-service-type.enum';

const normalizeOptionalString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class QueryPersonBenefitsDto {
  /** ID específico de afiliación contrato-persona */
  @IsOptional()
  @Transform(normalizeOptionalString)
  @IsUUID('4')
  readonly contractPersonId?: string;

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
