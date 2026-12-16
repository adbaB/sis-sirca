import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import type { InventoryAlertFilter } from '../interfaces/inventory-consolidated-report.interface';

const trimToUndefined = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const ALERT_FILTERS: readonly InventoryAlertFilter[] = [
  'ALL',
  'ALERTS_ONLY',
  'LOW_STOCK',
  'OUT_OF_STOCK',
  'EXPIRING_SOON',
  'EXPIRED',
];

/** Parámetros de consulta para el Reporte Consolidado de Inventario. */
export class InventoryConsolidatedQueryDto {
  /** Fecha inicio del Kardex (YYYY-MM-DD, America/Caracas). */
  @IsNotEmpty({ message: 'La fecha inicial (startDate) es requerida.' })
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'startDate debe tener formato válido YYYY-MM-DD.' })
  readonly startDate!: string;

  /** Fecha fin del Kardex (YYYY-MM-DD, America/Caracas). */
  @IsNotEmpty({ message: 'La fecha final (endDate) es requerida.' })
  @Transform(trimToUndefined)
  @IsDateString({}, { message: 'endDate debe tener formato válido YYYY-MM-DD.' })
  readonly endDate!: string;

  /** Filtro opcional por tipo de producto (MEDICAMENTO o MATERIAL_MEDICO). */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsEnum(InventoryProductType, { message: 'productType no es un tipo de producto válido.' })
  readonly productType?: InventoryProductType;

  /** Filtro opcional por categoría de inventario. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'categoryId debe ser un UUID v4 válido.' })
  readonly categoryId?: string;

  /** Filtro opcional por almacén específico. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsUUID('4', { message: 'warehouseId debe ser un UUID v4 válido.' })
  readonly warehouseId?: string;

  /** Filtro opcional para enfocar alertas de stock o vencimiento. */
  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(ALERT_FILTERS, { message: 'alertFilter no es un valor válido.' })
  readonly alertFilter?: InventoryAlertFilter;

  /** Ventana de días para alerta "Por Vencer" (1 a 365, por defecto 30). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'expirationWindowDays debe ser un número entero.' })
  @Min(1, { message: 'expirationWindowDays debe ser al menos 1 día.' })
  @Max(365, { message: 'expirationWindowDays no puede superar 365 días.' })
  readonly expirationWindowDays?: number;
}
