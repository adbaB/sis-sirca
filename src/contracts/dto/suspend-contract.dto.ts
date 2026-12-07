import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Payload opcional para suspender manualmente un contrato activo.
 */
export class SuspendContractDto {
  /** Motivo administrativo de la suspensión (opcional, máximo 500 caracteres). */
  @IsOptional()
  @IsString({ message: 'El motivo de suspensión debe ser una cadena de texto.' })
  @MaxLength(500, { message: 'El motivo de suspensión no puede exceder 500 caracteres.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  readonly reason?: string;
}
