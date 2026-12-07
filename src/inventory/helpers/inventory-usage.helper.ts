import { InvalidDomainOperationException } from '../../common/exceptions';
import { roundQuantity } from './inventory-domain.helper';

export interface VariantUsageInput {
  readonly isMeasurable?: boolean;
  readonly contentPerUnit?: number | null;
  readonly usageUnit?: string | null;
  readonly defaultUsageQuantity?: number | null;
}

export interface NormalizedVariantUsageConfig {
  readonly isMeasurable: boolean;
  readonly contentPerUnit: number | null;
  readonly usageUnit: string | null;
  readonly defaultUsageQuantity: number | null;
}

export interface VariantUsageMetrics {
  readonly isMeasurable: boolean;
  readonly stockDeductionPerUse: number;
  readonly usesPerStockUnit: number | null;
  readonly estimatedRemainingUses: number | null;
}

/**
 * Valida y normaliza la configuración de consumo por medida / fraccionado de una variante.
 * Soporta ambos modos:
 * - Fracción directa del envase (ej. `0.2` de `1 ROLLO`, sin `contentPerUnit`).
 * - Contenido total + sub-unidad (ej. `100 ML` por frasco, `20 ML` por uso).
 */
export function validateVariantUsageConfig(input: VariantUsageInput): NormalizedVariantUsageConfig {
  if (!input.isMeasurable) {
    return {
      isMeasurable: false,
      contentPerUnit: null,
      usageUnit: null,
      defaultUsageQuantity: null,
    };
  }

  const rawDefault = input.defaultUsageQuantity;
  if (rawDefault === undefined || rawDefault === null || Number(rawDefault) <= 0) {
    throw new InvalidDomainOperationException(
      'Debe especificar el uso base por paciente (> 0) para productos por medida.',
    );
  }
  const defaultUsageQuantity = roundQuantity(Number(rawDefault));
  if (defaultUsageQuantity <= 0) {
    throw new InvalidDomainOperationException('El uso base por paciente debe ser al menos 0.001.');
  }

  const hasContent = input.contentPerUnit !== undefined && input.contentPerUnit !== null;
  if (!hasContent) {
    const normalizedUnit = input.usageUnit?.trim().toUpperCase() || null;
    return {
      isMeasurable: true,
      contentPerUnit: null,
      usageUnit: normalizedUnit,
      defaultUsageQuantity,
    };
  }

  const contentPerUnit = roundQuantity(Number(input.contentPerUnit));
  if (contentPerUnit <= 0) {
    throw new InvalidDomainOperationException(
      'El contenido total por envase debe ser mayor que cero.',
    );
  }

  const usageUnit = input.usageUnit?.trim().toUpperCase() || '';
  if (!usageUnit) {
    throw new InvalidDomainOperationException(
      'Debe indicar la sub-unidad de medida (ej. ML, G, CM) cuando define el contenido por envase.',
    );
  }

  if (defaultUsageQuantity > contentPerUnit) {
    throw new InvalidDomainOperationException(
      `El uso base (${defaultUsageQuantity} ${usageUnit}) no puede superar el contenido total del envase (${contentPerUnit} ${usageUnit}).`,
    );
  }

  return {
    isMeasurable: true,
    contentPerUnit,
    usageUnit,
    defaultUsageQuantity,
  };
}

/**
 * Calcula cuánto stock del envase descuenta cada uso, cuántos usos rinde una unidad de envase
 * y cuántos usos completos quedan disponibles según el `currentStock`.
 */
export function computeVariantUsageMetrics(
  input: VariantUsageInput & { readonly currentStock?: number },
): VariantUsageMetrics {
  const defaultUsage = Number(input.defaultUsageQuantity ?? 0);
  if (!input.isMeasurable || !Number.isFinite(defaultUsage) || defaultUsage <= 0) {
    return {
      isMeasurable: false,
      stockDeductionPerUse: 1,
      usesPerStockUnit: null,
      estimatedRemainingUses: null,
    };
  }

  const contentPerUnit =
    input.contentPerUnit !== undefined && input.contentPerUnit !== null
      ? Number(input.contentPerUnit)
      : null;

  let stockDeductionPerUse: number;
  let usesPerStockUnit: number;

  if (contentPerUnit && contentPerUnit > 0) {
    stockDeductionPerUse = Math.max(0.001, roundQuantity(defaultUsage / contentPerUnit));
    usesPerStockUnit = roundQuantity(contentPerUnit / defaultUsage);
  } else {
    stockDeductionPerUse = Math.max(0.001, roundQuantity(defaultUsage));
    usesPerStockUnit = roundQuantity(1 / defaultUsage);
  }

  const stock = Math.max(0, roundQuantity(Number(input.currentStock ?? 0)));
  const estimatedRemainingUses = Math.floor(stock / stockDeductionPerUse + 1e-9);

  return {
    isMeasurable: true,
    stockDeductionPerUse,
    usesPerStockUnit,
    estimatedRemainingUses,
  };
}

/**
 * Convierte una cantidad de usos (ej. 2 usos) en la cantidad equivalente de stock a descontar.
 */
export function convertUsesToStockQuantity(usesCount: number, variant: VariantUsageInput): number {
  const safeUses = Number(usesCount);
  if (!Number.isFinite(safeUses) || safeUses <= 0) {
    throw new InvalidDomainOperationException('La cantidad de usos debe ser mayor que cero.');
  }
  const metrics = computeVariantUsageMetrics(variant);
  return roundQuantity(safeUses * metrics.stockDeductionPerUse);
}

/**
 * Convierte una medida en sub-unidad (ej. 30 ML) a fracción del envase de stock.
 */
export function convertMeasureToStockQuantity(
  measureAmount: number,
  variant: VariantUsageInput,
): number {
  const safeMeasure = Number(measureAmount);
  if (!Number.isFinite(safeMeasure) || safeMeasure <= 0) {
    throw new InvalidDomainOperationException('La medida a consumir debe ser mayor que cero.');
  }
  const contentPerUnit = Number(variant.contentPerUnit ?? 0);
  if (contentPerUnit > 0) {
    return Math.max(0.001, roundQuantity(safeMeasure / contentPerUnit));
  }
  return roundQuantity(safeMeasure);
}
