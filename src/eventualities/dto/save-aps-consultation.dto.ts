import { IsArray, IsBoolean, IsOptional, IsString, IsUUID, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ServiceRequestItemDto, TreatmentItemDto } from './save-aps-consultation-items.dto';

export { ServiceRequestItemDto, TreatmentItemDto };

export class SaveApsConsultationDto {
  @IsOptional()
  @IsString()
  primaryCie10Code?: string;

  @IsOptional()
  @IsArray()
  secondaryCie10Codes?: Array<{ code: string; description: string }>;

  @IsOptional()
  @IsString()
  reasonForConsultation?: string;

  @IsOptional()
  @IsString()
  currentIllness?: string;

  @IsOptional()
  @IsString()
  physicalExam?: string;

  @IsOptional()
  @IsString()
  medicalReport?: string;

  @IsOptional()
  @IsString()
  admissionDiagnosis?: string;

  @IsOptional()
  @IsString()
  dischargeDiagnosis?: string;

  @IsOptional()
  @IsString()
  generalTreatmentNotes?: string;

  @IsOptional()
  @IsUUID('4')
  doctorId?: string;

  @IsOptional()
  @IsBoolean()
  completeConsultation?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TreatmentItemDto)
  treatmentItems?: TreatmentItemDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceRequestItemDto)
  serviceRequests?: ServiceRequestItemDto[];
}
