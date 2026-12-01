import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { trimString } from './inventory-dto-transforms';

/**
 * Metadatos obligatorios de respaldo cuando se entrega inventario o se aplica
 * tratamiento a un colaborador perteneciente a un contrato de personal interno SIRCA.
 */
export class StaffDispensationMetadataDto {
  /** Motivo clínico que respalda la entrega al colaborador SIRCA (mínimo 5 caracteres). */
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El motivo clínico es obligatorio.' })
  @MinLength(5, { message: 'El motivo clínico debe tener al menos 5 caracteres.' })
  @MaxLength(1000)
  readonly clinicalReason: string;

  /** Departamento o gerencia a la que pertenece el colaborador SIRCA. */
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El departamento del colaborador es obligatorio.' })
  @MinLength(2, { message: 'El departamento debe tener al menos 2 caracteres.' })
  @MaxLength(120)
  readonly staffDepartment: string;

  /** Cargo o rol desempeñado por el colaborador SIRCA. */
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El cargo del colaborador es obligatorio.' })
  @MinLength(2, { message: 'El cargo debe tener al menos 2 caracteres.' })
  @MaxLength(120)
  readonly staffRole: string;

  /** UUID del usuario interno que autoriza la entrega o aplicación. */
  @Transform(({ value }) => trimString(value))
  @IsUUID(undefined, { message: 'El autorizador debe ser un UUID válido.' })
  @IsNotEmpty({ message: 'El autorizador es obligatorio.' })
  readonly authorizerUserId: string;
}
