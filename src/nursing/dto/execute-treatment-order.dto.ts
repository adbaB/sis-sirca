import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { trimOptionalString } from '../../inventory/dto/inventory-dto-transforms';
import { StaffDispensationMetadataDto } from '../../inventory/dto/staff-dispensation-metadata.dto';

/**
 * Signos vitales registrados por enfermería durante la aplicación del tratamiento.
 */
export class NursingVitalSignsDto {
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(40)
  readonly ta?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(40)
  readonly fc?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(40)
  readonly fr?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(40)
  readonly temp?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(40)
  readonly satO2?: string;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly notes?: string;
}

/**
 * Confirmación individual de medicamento aplicado o omitido en enfermería.
 */
export class ExecuteTreatmentOrderAppliedItemDto {
  @IsUUID('4', { message: 'El ID del ítem de la orden debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly orderItemId: string;

  @IsBoolean()
  readonly isApplied: boolean;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0, { message: 'La cantidad aplicada no puede ser negativa.' })
  readonly quantityApplied: number;
}

/**
 * Material médico del inventario SIRCA consumido durante la aplicación del tratamiento.
 */
export class ExecuteTreatmentOrderMaterialDto {
  @IsUUID('4', { message: 'El ID de variante del material debe ser un UUID válido.' })
  @IsNotEmpty()
  readonly variantId: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad de material utilizada debe ser mayor que cero.' })
  readonly quantityUsed: number;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(500)
  readonly notes?: string;
}

/**
 * Payload para ejecutar y cerrar la aplicación de una orden de tratamiento en enfermería.
 */
export class ExecuteTreatmentOrderDto {
  /** Almacén origen habilitado para aplicación de tratamiento (`allowsTreatmentApplication=true`). */
  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsUUID('4', { message: 'El ID del almacén debe ser un UUID válido.' })
  readonly warehouseId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecuteTreatmentOrderAppliedItemDto)
  readonly appliedItems: ExecuteTreatmentOrderAppliedItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExecuteTreatmentOrderMaterialDto)
  readonly materials: ExecuteTreatmentOrderMaterialDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => NursingVitalSignsDto)
  readonly vitalSigns?: NursingVitalSignsDto;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsString()
  @MaxLength(2000)
  readonly nursingNotes?: string;

  /** Metadatos obligatorios cuando la eventualidad pertenece a personal interno SIRCA. */
  @IsOptional()
  @ValidateNested()
  @Type(() => StaffDispensationMetadataDto)
  readonly staffDispensation?: StaffDispensationMetadataDto;
}
