import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsOptional, IsUUID } from 'class-validator';
import { EventualityType } from '../../eventualities/enums/eventuality.enum';

const trimToUndefined = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Parámetros de consulta para el Estado de Cuenta de Eventualidades (General y Detallado). */
export class EventualityStatementQueryDto {
  /** UUID del contrato a consultar. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'contractId debe ser un UUID v4 válido.' })
  readonly contractId?: string;

  /** UUID de la afiliación (ContractPerson) a consultar. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'contractPersonId debe ser un UUID v4 válido.' })
  readonly contractPersonId?: string;

  /** UUID de la persona a consultar en todos sus contratos. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'personId debe ser un UUID v4 válido.' })
  readonly personId?: string;

  /** UUID de la cartera comercial para filtrar contratos. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'portfolioId debe ser un UUID v4 válido.' })
  readonly portfolioId?: string;

  /** Filtro opcional por tipo de eventualidad. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsEnum(EventualityType, { message: 'eventualityType no es un tipo de eventualidad válido.' })
  readonly eventualityType?: EventualityType;

  /** Fecha inicial del rango (YYYY-MM-DD, America/Caracas). */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'startDate debe tener formato válido YYYY-MM-DD.' })
  readonly startDate?: string;

  /** Fecha final del rango (YYYY-MM-DD, America/Caracas). */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'endDate debe tener formato válido YYYY-MM-DD.' })
  readonly endDate?: string;
}
