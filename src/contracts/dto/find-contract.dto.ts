import { IsEnum, IsOptional, IsString, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ContractType } from '../enums/contract-type.enum';

export class FindContractDto extends PaginationQueryDto {
  /** Filtra contratos por tipo (INDIVIDUAL o CORPORATE). */
  @IsOptional()
  @IsEnum(ContractType)
  readonly contractType?: ContractType;
  @IsString()
  @IsOptional()
  search?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  legacyCode?: string;

  @IsString()
  @IsOptional()
  identityCard?: string;

  @IsString()
  @IsOptional()
  beneficiaryName?: string;

  @IsString()
  @IsOptional()
  status?: string;

  @IsUUID('4', { message: 'El advisorId debe ser un UUID válido.' })
  @IsOptional()
  advisorId?: string;

  @IsString()
  @IsOptional()
  stage?: string;

  @IsString()
  @IsOptional()
  month?: string;

  @IsString()
  @IsOptional()
  year?: string;
}
