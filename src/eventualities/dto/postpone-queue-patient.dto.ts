import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Payload opcional para posponer al final de la cola FIFO al primer turno en espera
 * cuando el paciente no acude al llamado.
 */
export class PostponeQueuePatientDto {
  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'El motivo no puede exceder los 300 caracteres.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  readonly reason?: string;
}
