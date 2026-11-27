import { roundMoney, roundQuantity } from './inventory-domain.helper';
import { normalizeSearchToken } from './inventory-search.helper';

export interface BoxConversionInput {
  readonly boxesCount?: number;
  readonly unitsPerBox?: number;
  readonly costPerBox?: number;
  readonly directQuantity?: number;
  readonly directUnitCost?: number;
}

export interface BoxConversionResult {
  readonly unitsPerBox: number;
  readonly totalUnits: number;
  readonly unitCost: number;
}

export interface ActiveIngredientCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly normalizedName: string;
  readonly aliases?: readonly string[];
  readonly therapeuticGroup?: string | null;
}

export interface IngredientSimilarityMatch {
  readonly item: ActiveIngredientCatalogItem;
  readonly similarity: number;
  readonly matchType: 'EXACT' | 'SUBSTRING' | 'FUZZY';
}

export interface IngredientLookupResult {
  readonly isExactMatch: boolean;
  readonly exactItem: ActiveIngredientCatalogItem | null;
  readonly bestFuzzySuggestion: IngredientSimilarityMatch | null;
  readonly matches: IngredientSimilarityMatch[];
}

export function convertBoxToMinimumUnit(input: BoxConversionInput): BoxConversionResult {
  const effectiveUnitsPerBox = Math.max(1, Math.trunc(input.unitsPerBox ?? 1));

  const totalUnits =
    input.boxesCount !== undefined && input.boxesCount > 0
      ? roundQuantity(input.boxesCount * effectiveUnitsPerBox)
      : roundQuantity(input.directQuantity ?? 0);

  const unitCost =
    input.costPerBox !== undefined && input.costPerBox >= 0 && effectiveUnitsPerBox > 0
      ? roundMoney(input.costPerBox / effectiveUnitsPerBox)
      : roundMoney(input.directUnitCost ?? 0);

  return {
    unitsPerBox: effectiveUnitsPerBox,
    totalUnits,
    unitCost,
  };
}

export function calculateLevenshteinSimilarity(a: string, b: string): number {
  const normA = normalizeSearchToken(a);
  const normB = normalizeSearchToken(b);

  if (!normA && !normB) return 1;
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const lenA = normA.length;
  const lenB = normB.length;
  let prevRow = Array.from({ length: lenB + 1 }, (_, j) => j);

  for (let i = 1; i <= lenA; i += 1) {
    const currRow = [i];
    for (let j = 1; j <= lenB; j += 1) {
      const cost = normA[i - 1] === normB[j - 1] ? 0 : 1;
      currRow[j] = Math.min(currRow[j - 1] + 1, prevRow[j] + 1, prevRow[j - 1] + cost);
    }
    prevRow = currRow;
  }

  const distance = prevRow[lenB];
  return 1 - distance / Math.max(lenA, lenB);
}

export function findSimilarIngredients(
  query: string,
  catalog: readonly ActiveIngredientCatalogItem[],
  minSimilarity = 0.72,
): IngredientLookupResult {
  const normQuery = normalizeSearchToken(query);
  if (!normQuery) {
    return {
      isExactMatch: false,
      exactItem: null,
      bestFuzzySuggestion: null,
      matches: [],
    };
  }

  let exactItem: ActiveIngredientCatalogItem | null = null;
  const matches: IngredientSimilarityMatch[] = [];

  for (const item of catalog) {
    const candidates = [item.normalizedName, ...(item.aliases ?? [])].map(normalizeSearchToken);

    if (candidates.some((c) => c === normQuery)) {
      exactItem = item;
      matches.push({ item, similarity: 1, matchType: 'EXACT' });
      continue;
    }

    if (candidates.some((c) => c.includes(normQuery) || normQuery.includes(c))) {
      matches.push({ item, similarity: 0.9, matchType: 'SUBSTRING' });
      continue;
    }

    let bestSim = 0;
    for (const candidate of candidates) {
      const sim = calculateLevenshteinSimilarity(normQuery, candidate);
      if (sim > bestSim) bestSim = sim;
    }

    if (bestSim >= minSimilarity) {
      matches.push({ item, similarity: bestSim, matchType: 'FUZZY' });
    }
  }

  matches.sort((a, b) => b.similarity - a.similarity);

  const bestFuzzySuggestion =
    !exactItem && matches.length > 0 && matches[0].similarity >= minSimilarity ? matches[0] : null;

  return {
    isExactMatch: Boolean(exactItem),
    exactItem,
    bestFuzzySuggestion,
    matches,
  };
}

export function generateNextSequentialCode(prefix: string, serial: number, pad = 4): string {
  const cleanPrefix = prefix.trim().toUpperCase();
  const padded = String(Math.max(1, Math.trunc(serial))).padStart(pad, '0');
  return `${cleanPrefix}-${padded}`;
}

export function buildAutoVariantSku(
  productCode: string,
  sequenceNumber: number,
  specLabel?: string | null,
): string {
  const cleanCode = productCode.trim().toUpperCase();
  const seq = String(Math.max(1, Math.trunc(sequenceNumber))).padStart(2, '0');
  const rawSpec = (specLabel ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);

  return rawSpec ? `${cleanCode}-${rawSpec}-${seq}` : `${cleanCode}-V${seq}`;
}
