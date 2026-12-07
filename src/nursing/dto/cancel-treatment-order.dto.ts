import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from '../../inventory/dto/inventory-dto-transforms';

/**
 * Payload para cancelar una orden de aplicación de tratamiento.
 */
export class CancelTreatmentOrderDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El motivo de cancelación es obligatorio.' })
  @MaxLength(500)
  readonly reason: string;
}
