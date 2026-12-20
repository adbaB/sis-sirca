import { roundMoney } from './inventory-domain.helper';

export interface ResolveBolivaresCostInput {
  readonly unitCostUsd?: number | null;
  readonly unitCostBs?: number | null;
  readonly costPerBoxBs?: number | null;
  readonly unitsPerBox?: number | null;
  readonly exchangeRate?: number | null;
}

export interface ResolvedBolivaresCost {
  readonly unitCostUsd: number;
  readonly unitCostBs: number;
  readonly exchangeRate: number | null;
}

function toFinitePositiveRate(value: number | null | undefined): number | null {
  if (value === undefined || value === null) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Number(parsed.toFixed(4));
}

function toNonNegativeMoney(value: number | null | undefined): number | null {
  if (value === undefined || value === null) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return roundMoney(parsed);
}

/**
 * Resuelve de forma consistente el costo unitario en USD y en Bolívares (Bs)
 * soportando captura en USD + tasa BCV, o captura directa en Bolívares (unitario o por caja).
 */
export function resolveBolivaresCost(input: ResolveBolivaresCostInput): ResolvedBolivaresCost {
  const unitsPerBox = Math.max(1, Math.floor(Number(input.unitsPerBox ?? 1) || 1));
  const rate = toFinitePositiveRate(input.exchangeRate);

  const boxBs = toNonNegativeMoney(input.costPerBoxBs);
  const directBs = toNonNegativeMoney(input.unitCostBs);
  const explicitBs = boxBs !== null ? roundMoney(boxBs / unitsPerBox) : directBs;

  const rawUsd = toNonNegativeMoney(input.unitCostUsd) ?? 0;

  if (explicitBs !== null) {
    const unitCostUsd = rawUsd > 0 ? rawUsd : rate ? roundMoney(explicitBs / rate) : 0;
    const inferredRate =
      rate ??
      (unitCostUsd > 0 && explicitBs > 0 ? Number((explicitBs / unitCostUsd).toFixed(4)) : null);
    return {
      unitCostUsd,
      unitCostBs: explicitBs,
      exchangeRate: inferredRate,
    };
  }

  return {
    unitCostUsd: rawUsd,
    unitCostBs: rate ? roundMoney(rawUsd * rate) : 0,
    exchangeRate: rate,
  };
}

/**
 * Calcula el importe total en Bolívares de un movimiento o existencia, redondeado a 2 decimales.
 */
export function computeTotalCostBs(quantity: number, unitCostBs: number): number {
  const safeQty = Math.max(0, Number(quantity) || 0);
  const safeUnitBs = Math.max(0, Number(unitCostBs) || 0);
  return roundMoney(safeQty * safeUnitBs);
}
