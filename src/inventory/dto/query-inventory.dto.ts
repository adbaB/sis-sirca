import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { trimString } from './inventory-dto-transforms';

export class QueryInventoryDto {
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  readonly search?: string;

  @IsOptional()
  @IsEnum(InventoryProductType)
  readonly productType?: InventoryProductType;

  @IsOptional()
  @IsUUID('4')
  readonly categoryId?: string;

  @IsOptional()
  @IsIn(['ALL', 'LOW_STOCK', 'OUT_OF_STOCK'])
  readonly stockStatus?: 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' = 'ALL';
}
