import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';

const trimToUndefined = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Parámetros de consulta para el Reporte de Inventario Valorizado en Bolívares. */
export class InventoryValuationBsQueryDto {
  /** Fecha inicial del rango (YYYY-MM-DD, America/Caracas). */
  @IsNotEmpty({ message: 'La fecha inicial (startDate) es requerida.' })
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'startDate debe tener formato válido YYYY-MM-DD.' })
  readonly startDate!: string;

  /** Fecha final del rango (YYYY-MM-DD, America/Caracas). */
  @IsNotEmpty({ message: 'La fecha final (endDate) es requerida.' })
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'endDate debe tener formato válido YYYY-MM-DD.' })
  readonly endDate!: string;

  /** Filtro opcional por almacén específico. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'warehouseId debe ser un UUID v4 válido.' })
  readonly warehouseId?: string;

  /** Filtro opcional por tipo de producto. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsEnum(InventoryProductType, { message: 'productType no es un tipo de producto válido.' })
  readonly productType?: InventoryProductType;

  /** Filtro opcional por categoría de inventario. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'categoryId debe ser un UUID v4 válido.' })
  readonly categoryId?: string;
}
