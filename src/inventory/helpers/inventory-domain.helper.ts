import { InvalidDomainOperationException } from '../../common/exceptions';
import { formatToISODateString, normalizeDateOnly } from '../../common/utils/date.util';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import type { IngredientConcentrationItem } from '../entities/inventory-product-variant.entity';

export interface FefoBatchCandidate {
  readonly id: string;
  readonly availableQuantity: number;
  readonly unitCost: number;
  readonly unitCostBs?: number | null;
  readonly exchangeRate?: number | null;
  readonly expirationDate?: string | Date | null;
  readonly status: InventoryBatchStatus;
  readonly createdAt: Date;
}

export interface FefoBatchAllocation {
  readonly batchId: string;
  readonly deductQuantity: number;
  readonly remainingInBatch: number;
  readonly unitCost: number;
  readonly unitCostBs: number;
  readonly exchangeRate: number | null;
}

export type ExpirationClassification = 'NO_EXPIRY' | 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';

export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeTextToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function sanitizeActiveIngredients(ingredients: readonly string[] | undefined): string[] {
  if (!ingredients || ingredients.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of ingredients) {
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    const normalized = normalizeTextToken(trimmed);
    if (seen.has(normalized)) continue;

    seen.add(normalized);
    cleaned.push(trimmed);
  }

  return cleaned;
}

export function buildNormalizedIngredientsKey(
  ingredients: readonly string[] | undefined,
): string | null {
  const cleaned = sanitizeActiveIngredients(ingredients);
  if (cleaned.length === 0) {
    return null;
  }

  const normalizedSorted = cleaned.map(normalizeTextToken).sort((a, b) => a.localeCompare(b));
  return normalizedSorted.join('|');
}

export function resolveConcentrationLabel(
  concentration: string | undefined | null,
  ingredientConcentrations: readonly IngredientConcentrationItem[] | undefined | null,
): string | null {
  const explicit = concentration?.replace(/\s+/g, ' ').trim();
  if (explicit) {
    return explicit;
  }

  if (!ingredientConcentrations || ingredientConcentrations.length === 0) {
    return null;
  }

  const amounts = ingredientConcentrations
    .map((item) => item.amount.replace(/\s+/g, ' ').trim())
    .filter((amount) => amount.length > 0);

  return amounts.length > 0 ? amounts.join(' / ') : null;
}

function parseIsoDayUtcMs(dateValue: string | Date): number | null {
  const iso = normalizeDateOnly(dateValue);
  if (!iso) return null;
  const parsed = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface FefoAllocationOptions {
  readonly excludeExpired?: boolean;
  readonly referenceDate?: Date;
}

function isBatchEligibleForFefo(
  batch: FefoBatchCandidate,
  excludeExpired: boolean,
  todayCaracasIso: string,
): boolean {
  if (batch.status !== InventoryBatchStatus.ACTIVE || Number(batch.availableQuantity) <= 0) {
    return false;
  }
  if (!excludeExpired || !batch.expirationDate) {
    return true;
  }
  const expIso = normalizeDateOnly(batch.expirationDate);
  return !expIso || expIso >= todayCaracasIso;
}

function compareFefoBatches(a: FefoBatchCandidate, b: FefoBatchCandidate): number {
  const aExp = a.expirationDate ? parseIsoDayUtcMs(a.expirationDate) : null;
  const bExp = b.expirationDate ? parseIsoDayUtcMs(b.expirationDate) : null;

  if (aExp !== null && bExp !== null) {
    if (aExp !== bExp) return aExp - bExp;
  } else if (aExp !== null) {
    return -1;
  } else if (bExp !== null) {
    return 1;
  }

  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

export function allocateFefoBatches(
  batches: readonly FefoBatchCandidate[],
  requestedQuantity: number,
  options?: FefoAllocationOptions,
): FefoBatchAllocation[] {
  const requested = roundQuantity(requestedQuantity);
  if (requested <= 0) {
    throw new InvalidDomainOperationException(
      'La cantidad solicitada para salida de inventario debe ser mayor que cero.',
    );
  }

  const excludeExpired = options?.excludeExpired ?? true;
  const todayCaracasIso = formatToISODateString(options?.referenceDate ?? new Date());
  const eligible = batches
    .filter((b) => isBatchEligibleForFefo(b, excludeExpired, todayCaracasIso))
    .slice()
    .sort(compareFefoBatches);

  const totalAvailable = roundQuantity(
    eligible.reduce((acc, batch) => acc + Number(batch.availableQuantity), 0),
  );
  if (totalAvailable < requested) {
    throw new InvalidDomainOperationException(
      `Stock insuficiente en lotes activos (disponible: ${totalAvailable}, solicitado: ${requested}).`,
    );
  }

  const allocations: FefoBatchAllocation[] = [];
  let remainingToDeduct = requested;
  for (const batch of eligible) {
    if (remainingToDeduct <= 0) break;
    const batchAvailable = roundQuantity(Number(batch.availableQuantity));
    const deductQuantity = roundQuantity(Math.min(remainingToDeduct, batchAvailable));
    allocations.push({
      batchId: batch.id,
      deductQuantity,
      remainingInBatch: roundQuantity(batchAvailable - deductQuantity),
      unitCost: roundMoney(Number(batch.unitCost)),
      unitCostBs: roundMoney(Number(batch.unitCostBs ?? 0)),
      exchangeRate:
        batch.exchangeRate !== undefined && batch.exchangeRate !== null
          ? Number(batch.exchangeRate)
          : null,
    });
    remainingToDeduct = roundQuantity(remainingToDeduct - deductQuantity);
  }

  return allocations;
}

export function classifyExpirationStatus(
  expirationDate: string | Date | null | undefined,
  referenceDate: Date = new Date(),
): ExpirationClassification {
  if (!expirationDate) {
    return 'NO_EXPIRY';
  }

  const expiryMs = parseIsoDayUtcMs(expirationDate);
  const refMs = parseIsoDayUtcMs(referenceDate);

  if (expiryMs === null || refMs === null) {
    return 'NO_EXPIRY';
  }

  if (expiryMs < refMs) {
    return 'EXPIRED';
  }

  const diffDays = (expiryMs - refMs) / 86_400_000;
  return diffDays <= 60 ? 'EXPIRING_SOON' : 'VALID';
}
