import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { computeTotalCostBs } from '../../inventory/helpers/inventory-bolivares.helper';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import type {
  InventoryValuationBsSummary,
  InventoryValuationBsVariantRow,
} from '../interfaces/inventory-valuation-bs-report.interface';

export interface ValuationBsVariantInput {
  readonly id: string;
  readonly sku: string;
  readonly alternativeCode?: string | null;
  readonly productName: string;
  readonly productType: InventoryProductType;
  readonly categoryName: string;
  readonly presentationLabel: string;
  readonly unitOfMeasure: string;
  readonly unitCostUsd: number;
  readonly unitCostBs: number;
}

export interface MutableLayerAccumulator {
  readonly variantId: string;
  readonly batchNumber: string;
  readonly layerUnitCostBs: number;
  openingStock: number;
  openingValueUsd: number;
  openingValueBs: number;
  entriesQty: number;
  entriesValueUsd: number;
  entriesValueBs: number;
  exitsQty: number;
  exitsValueUsd: number;
  exitsValueBs: number;
}

export function resolveVariantCode(variant: ValuationBsVariantInput): string {
  const alt = variant.alternativeCode?.trim();
  return alt && alt.length > 0 ? alt : variant.sku;
}

export function resolveVariantDescription(variant: ValuationBsVariantInput): string {
  return variant.presentationLabel && variant.presentationLabel !== '-'
    ? `${variant.productName} (${variant.presentationLabel})`
    : variant.productName;
}

export function finalizeArt177RowsAndSummary(
  accumulators: Iterable<MutableLayerAccumulator>,
  variantById: ReadonlyMap<string, ValuationBsVariantInput>,
): {
  readonly rows: InventoryValuationBsVariantRow[];
  readonly summary: InventoryValuationBsSummary;
} {
  const rows: InventoryValuationBsVariantRow[] = [];
  const distinctVariants = new Set<string>();
  let totalOpeningStock = 0;
  let totalOpeningValueBs = 0;
  let totalOpeningValueUsd = 0;
  let totalEntriesQty = 0;
  let totalEntriesValueBs = 0;
  let totalEntriesValueUsd = 0;
  let totalExitsQty = 0;
  let totalExitsValueBs = 0;
  let totalExitsValueUsd = 0;
  let totalClosingStock = 0;
  let totalClosingValueBs = 0;
  let totalClosingValueUsd = 0;

  for (const acc of accumulators) {
    const v = variantById.get(acc.variantId);
    if (!v) continue;

    const selfConsumptionQty = 0;
    const selfConsumptionValueBs = 0;
    const closingStock = roundQuantity(
      Math.max(0, acc.openingStock + acc.entriesQty - acc.exitsQty - selfConsumptionQty),
    );
    const hasActivity =
      acc.openingStock > 0 || acc.entriesQty > 0 || acc.exitsQty > 0 || closingStock > 0;
    if (!hasActivity) continue;

    distinctVariants.add(v.id);
    const costBs = acc.layerUnitCostBs;
    const openingUnitCostBs = acc.openingStock > 0 ? costBs : 0;
    const openingValueBs =
      openingUnitCostBs > 0
        ? computeTotalCostBs(acc.openingStock, openingUnitCostBs)
        : acc.openingValueBs;
    const entriesUnitCostBs = acc.entriesQty > 0 ? costBs : 0;
    const entriesValueBs =
      entriesUnitCostBs > 0
        ? computeTotalCostBs(acc.entriesQty, entriesUnitCostBs)
        : acc.entriesValueBs;
    const exitsUnitCostBs = acc.exitsQty > 0 ? costBs : 0;
    const exitsValueBs =
      exitsUnitCostBs > 0 ? computeTotalCostBs(acc.exitsQty, exitsUnitCostBs) : acc.exitsValueBs;
    const closingValueBs =
      closingStock === 0
        ? 0
        : costBs > 0
          ? computeTotalCostBs(closingStock, costBs)
          : roundMoney(Math.max(0, openingValueBs + entriesValueBs - exitsValueBs));
    const closingValueUsd =
      closingStock === 0
        ? 0
        : roundMoney(Math.max(0, acc.openingValueUsd + acc.entriesValueUsd - acc.exitsValueUsd));
    const isNewEntryInPeriod = acc.openingStock === 0 && acc.entriesQty > 0;

    rows.push({
      variantId: v.id,
      code: resolveVariantCode(v),
      sku: v.sku,
      alternativeCode: v.alternativeCode ?? null,
      batchNumber: acc.batchNumber,
      productName: v.productName,
      description: resolveVariantDescription(v),
      productType: v.productType,
      categoryName: v.categoryName,
      presentationLabel: v.presentationLabel,
      unitOfMeasure: v.unitOfMeasure,
      layerUnitCostBs: costBs,
      unitCostUsd: roundMoney(Number(v.unitCostUsd || 0)),
      unitCostBs: costBs,
      openingStock: acc.openingStock,
      openingUnitCostBs,
      openingValueUsd: acc.openingValueUsd,
      openingValueBs,
      entriesQty: acc.entriesQty,
      entriesUnitCostBs,
      entriesValueUsd: acc.entriesValueUsd,
      entriesValueBs,
      exitsQty: acc.exitsQty,
      exitsUnitCostBs,
      exitsValueUsd: acc.exitsValueUsd,
      exitsValueBs,
      selfConsumptionQty,
      selfConsumptionValueBs,
      closingStock,
      closingValueUsd,
      closingValueBs,
      isNewEntryInPeriod,
    });

    totalOpeningStock = roundQuantity(totalOpeningStock + acc.openingStock);
    totalOpeningValueBs = roundMoney(totalOpeningValueBs + openingValueBs);
    totalOpeningValueUsd = roundMoney(totalOpeningValueUsd + acc.openingValueUsd);
    totalEntriesQty = roundQuantity(totalEntriesQty + acc.entriesQty);
    totalEntriesValueBs = roundMoney(totalEntriesValueBs + entriesValueBs);
    totalEntriesValueUsd = roundMoney(totalEntriesValueUsd + acc.entriesValueUsd);
    totalExitsQty = roundQuantity(totalExitsQty + acc.exitsQty);
    totalExitsValueBs = roundMoney(totalExitsValueBs + exitsValueBs);
    totalExitsValueUsd = roundMoney(totalExitsValueUsd + acc.exitsValueUsd);
    totalClosingStock = roundQuantity(totalClosingStock + closingStock);
    totalClosingValueBs = roundMoney(totalClosingValueBs + closingValueBs);
    totalClosingValueUsd = roundMoney(totalClosingValueUsd + closingValueUsd);
  }

  rows.sort((a, b) => {
    if (a.isNewEntryInPeriod !== b.isNewEntryInPeriod) {
      return a.isNewEntryInPeriod ? 1 : -1;
    }
    const descCmp = a.description.localeCompare(b.description, 'es');
    if (descCmp !== 0) return descCmp;
    const codeCmp = a.code.localeCompare(b.code, 'es');
    if (codeCmp !== 0) return codeCmp;
    const batchCmp = a.batchNumber.localeCompare(b.batchNumber, 'es');
    if (batchCmp !== 0) return batchCmp;
    return a.layerUnitCostBs - b.layerUnitCostBs;
  });

  return {
    rows,
    summary: {
      totalLayers: rows.length,
      totalVariants: distinctVariants.size,
      totalOpeningStock,
      totalOpeningValueBs,
      totalOpeningValueUsd,
      totalEntriesQty,
      totalEntriesValueBs,
      totalEntriesValueUsd,
      totalExitsQty,
      totalExitsValueBs,
      totalExitsValueUsd,
      totalSelfConsumptionQty: 0,
      totalSelfConsumptionValueBs: 0,
      totalClosingStock,
      totalClosingValueBs,
      totalClosingValueUsd,
    },
  };
}
