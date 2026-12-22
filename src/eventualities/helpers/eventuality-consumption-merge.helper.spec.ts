import { describe, expect, it } from 'vitest';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import {
  buildOcrExtractionDetailPayloads,
  computeMergedConsumptionTotals,
  partitionConsumptionItemsForOcrReplace,
} from './eventuality-consumption-merge.helper';

describe('eventuality-consumption-merge.helper', () => {
  it('replaces only OCR rows and preserves manual, preloaded service, and SIRCA inventory items', () => {
    const existing = [
      {
        id: 'ocr-1',
        sourceType: ExtractionSourceType.OCR,
        status: ExtractionStatus.EXTRACTED,
      },
      {
        id: 'manual-1',
        sourceType: ExtractionSourceType.MANUAL,
        status: ExtractionStatus.ADDED,
      },
      {
        id: 'study-1',
        sourceType: ExtractionSourceType.MANUAL,
        status: ExtractionStatus.ADDED,
        medicalServiceId: 'srv-1',
      },
      {
        id: 'sirca-1',
        sourceType: ExtractionSourceType.SIRCA_INVENTORY,
        status: ExtractionStatus.ADDED,
      },
      {
        id: 'fixed-1',
        sourceType: ExtractionSourceType.FIXED_CHARGE,
        status: ExtractionStatus.ADDED,
      },
    ] as unknown as EventualityExtractionDetail[];

    const result = partitionConsumptionItemsForOcrReplace(existing);

    expect(result.replaceableOcrIds).toEqual(['ocr-1']);
    expect(result.preservedItems.map((i) => i.id)).toEqual([
      'manual-1',
      'study-1',
      'sirca-1',
      'fixed-1',
    ]);
  });

  it('builds OCR payloads with explicit ExtractionSourceType.OCR', () => {
    const payloads = buildOcrExtractionDetailPayloads(
      'evt-1',
      [
        {
          name: 'Sutura Nylon',
          quantity: 1,
          unitCost: 12,
          totalCost: 12,
          category: ConsumptionCategory.MATERIAL,
        },
      ],
      2,
      null,
      'https://s3/file.pdf',
    );

    expect(payloads[0].sourceType).toBe(ExtractionSourceType.OCR);
    expect(payloads[0].calculatedSalePrice).toBe(24);
  });

  it('computes merged totals preserving SIRCA policy coverage rules', () => {
    const merged = [
      {
        sourceType: ExtractionSourceType.MANUAL,
        status: ExtractionStatus.ADDED,
        totalCost: 20,
      },
      {
        sourceType: ExtractionSourceType.OCR,
        status: ExtractionStatus.EXTRACTED,
        totalCost: 30,
      },
      {
        sourceType: ExtractionSourceType.SIRCA_INVENTORY,
        status: ExtractionStatus.ADDED,
        totalCost: 10,
        calculatedSalePrice: 25,
        inventoryVariant: { product: { isCoveredByPolicy: true } },
      },
      {
        sourceType: ExtractionSourceType.SIRCA_INVENTORY,
        status: ExtractionStatus.ADDED,
        totalCost: 5,
        calculatedSalePrice: 15,
        inventoryVariant: { product: { isCoveredByPolicy: false } },
      },
    ] as unknown as EventualityExtractionDetail[];

    const totals = computeMergedConsumptionTotals(merged, 2);

    expect(totals.totalCostBase).toBe(65);
    expect(totals.newEstimatedCoverage).toBe(125); // (20 + 30)*2 + 25 + 0
  });
});
