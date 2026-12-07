import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { summarizePreservedSircaItems } from './eventuality-finalization.helper';

export interface OcrExtractedItemInput {
  readonly name: string;
  readonly quantity: number;
  readonly unitCost: number;
  readonly totalCost: number;
  readonly unitCostBs?: number | null;
  readonly totalCostBs?: number | null;
  readonly category: ConsumptionCategory;
  readonly rawLineText?: string;
}

/**
 * Determina si un renglón existente proviene de una extracción IA previa y puede reemplazarse
 * al re-subir una hoja de consumo, preservando siempre los renglones MANUAL y SIRCA_INVENTORY.
 */
export function isPreviousOcrExtractionItem(item: EventualityExtractionDetail): boolean {
  if (item.sourceType === ExtractionSourceType.SIRCA_INVENTORY) return false;
  if (item.sourceType === ExtractionSourceType.OCR) return true;
  return (
    item.sourceType === ExtractionSourceType.MANUAL &&
    Boolean(item.rawLineText) &&
    item.status === ExtractionStatus.EXTRACTED &&
    !item.medicalServiceId
  );
}

/**
 * Separa los renglones existentes en IDs OCR reemplazables y renglones preservados.
 */
export function partitionConsumptionItemsForOcrReplace(
  existingItems: readonly EventualityExtractionDetail[],
): {
  readonly replaceableOcrIds: string[];
  readonly preservedItems: EventualityExtractionDetail[];
} {
  const replaceableOcrIds: string[] = [];
  const preservedItems: EventualityExtractionDetail[] = [];

  for (const item of existingItems) {
    if (isPreviousOcrExtractionItem(item)) {
      if (item.id) replaceableOcrIds.push(item.id);
    } else {
      preservedItems.push(item);
    }
  }

  return { replaceableOcrIds, preservedItems };
}

/**
 * Construye los payloads de detalle de extracción marcando explícitamente `sourceType = OCR`.
 */
export function buildOcrExtractionDetailPayloads(
  eventualityId: string,
  items: readonly OcrExtractedItemInput[],
  appliedFactor: number,
  cutoffDate: string | null,
  sourceFileUrl: string,
) {
  return items.map((it) => ({
    eventualityId,
    category: it.category,
    itemName: it.name,
    quantity: it.quantity,
    unitCost: it.unitCost,
    totalCost: it.totalCost,
    unitCostBs: it.unitCostBs ?? null,
    totalCostBs: it.totalCostBs ?? null,
    calculatedSalePrice: Number((it.totalCost * appliedFactor).toFixed(2)),
    status: ExtractionStatus.EXTRACTED,
    sourceType: ExtractionSourceType.OCR,
    rawLineText: it.rawLineText,
    cutoffDate: cutoffDate ? new Date(cutoffDate) : null,
    sourceFileUrl,
  }));
}

/**
 * Calcula costo total y cobertura estimada combinando ítems preservados (MANUAL + SIRCA_INVENTORY)
 * con los ítems OCR activos.
 */
export function computeMergedConsumptionTotals(
  allItems: readonly EventualityExtractionDetail[],
  appliedFactor: number,
): {
  readonly totalCostBase: number;
  readonly newEstimatedCoverage: number;
} {
  const { nonSircaItems, sircaTotalCost, sircaCoverage } = summarizePreservedSircaItems(allItems);
  const activeEditable = nonSircaItems.filter((i) => i.status !== ExtractionStatus.REMOVED);
  const editableTotalCost = Number(
    activeEditable.reduce((sum, i) => sum + Number(i.totalCost || 0), 0).toFixed(2),
  );
  const totalCostBase = Number((editableTotalCost + sircaTotalCost).toFixed(2));
  const newEstimatedCoverage = Number(
    (editableTotalCost * appliedFactor + sircaCoverage).toFixed(2),
  );

  return { totalCostBase, newEstimatedCoverage };
}
