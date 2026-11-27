import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * DTO restringido para actualización de perfil propio del médico (`PUT /doctors/me`).
 * Excluye explícitamente campos de privilegios/configuración administrativa
 * (`canAttendAps`, `canScheduleConsultations`, `isMedicalAuditor`, `userId`,
 * `isActive`, `defaultMedicalServiceId`).
 */
export class UpdateMyDoctorProfileDto {
  /** Nombre del médico. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'El nombre no puede estar vacío.' })
  readonly firstName?: string;

  /** Apellido del médico. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'El apellido no puede estar vacío.' })
  readonly lastName?: string;

  /** Tipo de documento de identidad (V, E, J, P). */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'El tipo de documento no puede estar vacío.' })
  readonly typeIdentityCard?: string;

  /** Número de cédula de identidad. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'La cédula de identidad no puede estar vacía.' })
  readonly identityCard?: string;

  /** Fecha de egreso universitario (YYYY-MM-DD). */
  @IsOptional()
  @Transform(trimString)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsDateString({}, { message: 'La fecha de egreso debe ser una fecha válida (YYYY-MM-DD).' })
  readonly graduationDate?: string | null;

  /** Especialidad médica. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'La especialidad no puede estar vacía.' })
  readonly specialty?: string;

  /** Número de registro MPPS. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'El número de MPPS no puede estar vacío.' })
  readonly mpps?: string;

  /** Número de colegio médico (COMEZU). */
  @IsOptional()
  @Transform(trimString)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsString()
  readonly comezu?: string | null;

  /** Teléfono de contacto. */
  @IsOptional()
  @Transform(trimString)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsString()
  readonly phone?: string | null;

  /** Correo electrónico profesional. */
  @IsOptional()
  @Transform(trimString)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsEmail({}, { message: 'El correo electrónico debe ser válido.' })
  readonly email?: string | null;

  /** URL de firma digital en S3. */
  @IsOptional()
  @Transform(trimString)
  @ValidateIf((_, value) => value !== undefined && value !== null && value !== '')
  @IsString()
  readonly digitalSignatureUrl?: string | null;
}
