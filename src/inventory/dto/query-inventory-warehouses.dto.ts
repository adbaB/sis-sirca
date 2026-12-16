import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import type { WarehouseCapability } from '../helpers/inventory-warehouse.helper';
import { trimOptionalString } from './inventory-dto-transforms';

/**
 * Filtros para consultar el catálogo de almacenes de inventario.
 */
export class QueryInventoryWarehousesDto {
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  readonly includeInactive?: boolean = false;

  @IsOptional()
  @Transform(({ value }) => trimOptionalString(value))
  @IsIn(['DISPATCH', 'TREATMENT_APPLICATION'], {
    message: 'La capacidad debe ser DISPATCH o TREATMENT_APPLICATION.',
  })
  readonly capability?: WarehouseCapability;
}
