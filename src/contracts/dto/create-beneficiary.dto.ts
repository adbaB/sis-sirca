import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsString,
  IsUUID,
  IsOptional,
  IsArray,
  ValidateIf,
  ValidateNested,
  IsNumber,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { PersonRole, Parentesco } from '../entities/contract-person.entity';
import { HealthDeclarationDto } from './health-declaration.dto';
import { CreateContractPersonExclusionDto } from './create-contract-person-exclusion.dto';

export class CreateBeneficiaryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEnum(TypeIdentityCard)
  @IsNotEmpty()
  typeIdentityCard: TypeIdentityCard;

  @IsString()
  @IsNotEmpty()
  identityCard: string;

  @IsDateString()
  @IsOptional()
  birthDate?: string;

  @IsBoolean()
  @IsOptional()
  gender?: boolean;

  @ValidateIf((o: CreateBeneficiaryDto) => o.role !== PersonRole.TITULAR)
  @IsUUID()
  @IsNotEmpty({ message: 'Se requiere un plan para afiliar a una persona a este contrato.' })
  planId?: string;

  @IsEnum(PersonRole)
  @IsNotEmpty()
  role: PersonRole;

  @IsDateString(
    {},
    { message: 'La fecha de afiliación debe tener un formato de fecha válido (YYYY-MM-DD).' },
  )
  @IsOptional()
  affiliationDate?: string;

  @IsBoolean()
  @IsNotEmpty()
  isBillingOwner: boolean;

  @IsBoolean()
  @IsOptional()
  replaceTitular?: boolean;

  @IsUUID()
  @IsOptional()
  contractId?: string;

  @IsEnum(Parentesco)
  @IsOptional()
  relationship?: Parentesco;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  alternatePhone?: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  state?: string;

  @IsString()
  @IsOptional()
  postalCode?: string;

  @IsNumber()
  @IsOptional()
  weight?: number;

  @IsNumber()
  @IsOptional()
  height?: number;

  @IsString()
  @IsOptional()
  occupation?: string;

  @IsString()
  @IsOptional()
  legalRepresentative?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => HealthDeclarationDto)
  healthDeclarations?: HealthDeclarationDto[];

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => CreateContractPersonExclusionDto)
  exclusions?: CreateContractPersonExclusionDto[];
}
