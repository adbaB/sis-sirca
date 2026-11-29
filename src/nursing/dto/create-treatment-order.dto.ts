import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { trimOptionalString, trimString } from '../../inventory/dto/inventory-dto-transforms';

/**
 * Renglón de medicamento incluido en una orden manual de aplicación de tratamiento.
 */
export class CreateTreatmentOrderItemDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID de ítem de tratamiento debe ser un UUID válido.' })
  readonly treatmentItemId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID('4', { message: 'El ID de variante de inventario debe ser un UUID válido.' })
  readonly inventoryVariantId?: string | null;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre del medicamento es obligatorio.' })
  @MaxLength(255)
  readonly medicationName: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'La dosis indicada es obligatoria.' })
  @MaxLength(150)
  readonly dosage: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(100)
  readonly administrationRoute?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad ordenada debe ser mayor que cero.' })
  readonly quantityOrdered: number;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(1000)
  readonly instructions?: string;
}

/**
 * Payload para emitir manualmente una orden de aplicación de tratamiento para enfermería.
 */
export class CreateTreatmentOrderDto {
  @IsUUID('4', { message: 'El ID de eventualidad debe ser un UUID válido.' })
  @IsNotEmpty({ message: 'La eventualidad es obligatoria.' })
  readonly eventualityId: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(2000)
  readonly clinicalIndications?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Debe especificar al menos un medicamento en la orden.' })
  @ValidateNested({ each: true })
  @Type(() => CreateTreatmentOrderItemDto)
  readonly items: CreateTreatmentOrderItemDto[];
}
