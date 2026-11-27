import { Transform, Type, plainToInstance } from 'class-transformer';
import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';
import { ServiceRequestItemDto } from './save-aps-consultation.dto';

function parseServiceRequestsValue({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (!Array.isArray(parsed)) return parsed;
  return parsed.map((item) => plainToInstance(ServiceRequestItemDto, item));
}

export class UploadMedicalReportDto {
  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  readonly medicalReportUrl?: string;

  @IsOptional()
  @IsString()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  readonly medicalReportNotes?: string;

  @IsOptional()
  @Transform(parseServiceRequestsValue)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ServiceRequestItemDto)
  readonly serviceRequests?: ServiceRequestItemDto[];
}
