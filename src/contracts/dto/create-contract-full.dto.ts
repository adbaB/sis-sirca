import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ContractType } from '../enums/contract-type.enum';
import { AffiliatePersonDto } from './affiliate-person.dto';

export { AffiliatePersonDto };

export class CreateContractFullDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  legacyCode?: string;

  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de afiliación debe tener formato YYYY-MM-DD.',
  })
  @IsNotEmpty()
  affiliationDate: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'La fecha de inicio debe tener un formato de fecha válido (YYYY-MM-DD).' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de inicio debe tener formato YYYY-MM-DD.',
  })
  startDate?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'La fecha de vencimiento debe tener un formato de fecha válido (YYYY-MM-DD).' },
  )
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de vencimiento debe tener formato YYYY-MM-DD.',
  })
  expirationDate?: string;

  @IsNotEmpty()
  @IsUUID()
  advisorId: string;

  @IsOptional()
  @IsUUID()
  portfolioId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  retentionPercentage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  advisorCommission?: number;

  @IsOptional()
  @IsBoolean()
  excludeFromNextBilling?: boolean;

  @IsOptional()
  @IsBoolean()
  isInternalStaff?: boolean;

  /** Tipo de contrato: INDIVIDUAL (por defecto) o CORPORATE (empresas). */
  @IsOptional()
  @IsEnum(ContractType, { message: 'El tipo de contrato debe ser INDIVIDUAL o CORPORATE.' })
  readonly contractType?: ContractType;

  @IsOptional()
  @IsInt({ message: 'El día de corte debe ser un número entero' })
  @Min(1, { message: 'El día de corte no puede ser menor a 1' })
  @Max(31, { message: 'El día de corte no puede ser mayor a 31' })
  cutoffDay?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @ArrayMinSize(1)
  @Type(() => AffiliatePersonDto)
  affiliates: AffiliatePersonDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  attachments?: string[];
}
