import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Payload requerido para anular/cancelar una eventualidad antes de facturación.
 */
export class CancelEventualityDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'El motivo de anulación debe ser un texto válido.' })
  @IsNotEmpty({ message: 'El motivo de anulación es obligatorio.' })
  @MinLength(3, { message: 'El motivo de anulación debe tener al menos 3 caracteres.' })
  @MaxLength(500, { message: 'El motivo de anulación no puede exceder los 500 caracteres.' })
  readonly reason: string;
}
