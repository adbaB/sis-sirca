import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsOptional, IsString, ValidateNested } from 'class-validator';
import { ServiceRequestItemDto, TreatmentItemDto } from './save-aps-consultation-items.dto';

const trimOptional = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SaveInterconsultationDto {
  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly primaryCie10Code?: string;

  @IsOptional()
  @IsArray()
  readonly secondaryCie10Codes?: Array<{ code: string; description: string }>;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly reasonForConsultation?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly currentIllness?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly physicalExam?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly medicalReport?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly admissionDiagnosis?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly dischargeDiagnosis?: string;

  @IsOptional()
  @IsString()
  @Transform(trimOptional)
  readonly generalTreatmentNotes?: string;

  @IsOptional()
  @IsBoolean()
  readonly completeInterconsultation?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TreatmentItemDto)
  readonly treatmentItems?: TreatmentItemDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceRequestItemDto)
  readonly serviceRequests?: ServiceRequestItemDto[];
}
