import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsEnum,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ServiceRequestType } from '../entities/eventuality-service-request.entity';
import { TreatmentApplicationMode } from '../entities/eventuality-treatment-item.entity';

export class TreatmentItemDto {
  @IsNotEmpty({ message: 'El nombre del medicamento es obligatorio.' })
  @IsString()
  medicationName: string;

  @IsOptional()
  @IsString()
  presentation?: string;

  @IsNotEmpty({ message: 'La dosis es obligatoria.' })
  @IsString()
  dosage: string;

  @IsNotEmpty({ message: 'La frecuencia es obligatoria.' })
  @IsString()
  frequency: string;

  @IsNotEmpty({ message: 'La duración es obligatoria.' })
  @IsString()
  duration: string;

  @IsOptional()
  @IsString()
  administrationRoute?: string;

  @IsOptional()
  @IsString()
  instructions?: string;

  @IsOptional()
  @IsNumber()
  sortOrder?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID('4', { message: 'El identificador de variante de inventario debe ser un UUID válido.' })
  readonly inventoryVariantId?: string | null;

  @IsOptional()
  @IsEnum(TreatmentApplicationMode, {
    message: 'El modo de aplicación debe ser AMBULATORY_RECIPE o NURSING_ORDER.',
  })
  readonly applicationMode?: TreatmentApplicationMode;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001, { message: 'La cantidad solicitada debe ser mayor que cero.' })
  readonly quantityRequested?: number | null;
}

export class ServiceRequestItemDto {
  @IsOptional()
  @IsUUID('4')
  readonly id?: string;

  @IsNotEmpty({ message: 'El tipo de solicitud es obligatorio.' })
  @IsIn([
    ServiceRequestType.LABORATORY,
    ServiceRequestType.IMAGING,
    ServiceRequestType.SPECIAL_STUDY,
    ServiceRequestType.CONSULTATION,
    ServiceRequestType.HOSPITALIZATION,
  ])
  requestType: ServiceRequestType;

  @IsOptional()
  @IsUUID('4')
  medicalServiceId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== undefined && v !== '')
  @IsUUID('4', { message: 'El médico asignado a la interconsulta debe ser un UUID válido.' })
  readonly assignedDoctorId?: string | null;

  @IsNotEmpty({ message: 'El nombre del servicio o estudio es obligatorio.' })
  @IsString()
  serviceName: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsString()
  clinicalJustification?: string;

  @IsOptional()
  @IsIn(['NORMAL', 'URGENT'])
  priority?: 'NORMAL' | 'URGENT';
}
