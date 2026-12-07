import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import {
  computeVariantUsageMetrics,
  convertMeasureToStockQuantity,
  convertUsesToStockQuantity,
  validateVariantUsageConfig,
} from './inventory-usage.helper';

describe('inventory-usage.helper', () => {
  it('supports direct fraction mode (e.g. adhesive using 0.2 per patient)', () => {
    const config = validateVariantUsageConfig({
      isMeasurable: true,
      defaultUsageQuantity: 0.2,
    });
    expect(config).toEqual({
      isMeasurable: true,
      contentPerUnit: null,
      usageUnit: null,
      defaultUsageQuantity: 0.2,
    });

    const metrics = computeVariantUsageMetrics({ ...config, currentStock: 3 });
    expect(metrics).toEqual({
      isMeasurable: true,
      stockDeductionPerUse: 0.2,
      usesPerStockUnit: 5,
      estimatedRemainingUses: 15,
    });

    expect(convertUsesToStockQuantity(2, config)).toBe(0.4);
  });

  it('supports content + sub-unit mode (e.g. 100 ML bottle with 20 ML per use)', () => {
    const config = validateVariantUsageConfig({
      isMeasurable: true,
      contentPerUnit: 100,
      usageUnit: ' ml ',
      defaultUsageQuantity: 20,
    });
    expect(config.usageUnit).toBe('ML');

    const metrics = computeVariantUsageMetrics({ ...config, currentStock: 2.5 });
    expect(metrics).toEqual({
      isMeasurable: true,
      stockDeductionPerUse: 0.2,
      usesPerStockUnit: 5,
      estimatedRemainingUses: 12,
    });

    expect(convertMeasureToStockQuantity(30, config)).toBe(0.3);
  });

  it('clears usage fields when isMeasurable is false', () => {
    expect(
      validateVariantUsageConfig({
        isMeasurable: false,
        contentPerUnit: 100,
        usageUnit: 'ML',
        defaultUsageQuantity: 20,
      }),
    ).toEqual({
      isMeasurable: false,
      contentPerUnit: null,
      usageUnit: null,
      defaultUsageQuantity: null,
    });

    expect(computeVariantUsageMetrics({ isMeasurable: false, currentStock: 5 })).toEqual({
      isMeasurable: false,
      stockDeductionPerUse: 1,
      usesPerStockUnit: null,
      estimatedRemainingUses: null,
    });
  });

  it('rejects invalid usage configurations', () => {
    expect(() =>
      validateVariantUsageConfig({ isMeasurable: true, defaultUsageQuantity: 0 }),
    ).toThrow(InvalidDomainOperationException);

    expect(() =>
      validateVariantUsageConfig({
        isMeasurable: true,
        contentPerUnit: 100,
        defaultUsageQuantity: 20,
      }),
    ).toThrow(InvalidDomainOperationException);

    expect(() =>
      validateVariantUsageConfig({
        isMeasurable: true,
        contentPerUnit: 50,
        usageUnit: 'ML',
        defaultUsageQuantity: 60,
      }),
    ).toThrow(InvalidDomainOperationException);
  });
});
