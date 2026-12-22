import { describe, expect, it } from 'vitest';
import {
  ConsumptionCategory,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import {
  buildFixedChargeExtractionPayloads,
  calculateFixedChargeLineTotal,
  summarizeFixedChargesCost,
} from './eventuality-fixed-charges.helper';

describe('eventuality-fixed-charges.helper', () => {
  describe('calculateFixedChargeLineTotal', () => {
    it('calculates rounded 2-decimal total for fractional quantities', () => {
      expect(calculateFixedChargeLineTotal(1.5, 12.33)).toBe(18.5);
      expect(calculateFixedChargeLineTotal(2, 15)).toBe(30);
      expect(calculateFixedChargeLineTotal(0.25, 10)).toBe(2.5);
    });
  });

  describe('summarizeFixedChargesCost', () => {
    it('returns 0 for an empty charge list', () => {
      expect(summarizeFixedChargesCost([])).toBe(0);
    });

    it('sums line totals accurately across multiple fixed charges', () => {
      expect(
        summarizeFixedChargesCost([
          { quantity: 1, unitCost: 25 },
          { quantity: 1.5, unitCost: 12.33 },
          { quantity: 2, unitCost: 3.1 },
        ]),
      ).toBe(49.7);
    });
  });

  describe('buildFixedChargeExtractionPayloads', () => {
    it('returns empty payloads and zero totals when no charges are provided', () => {
      const result = buildFixedChargeExtractionPayloads('evt-1', [], 2.0);
      expect(result).toEqual({
        payloads: [],
        totalFixedCost: 0,
        totalFixedSalePrice: 0,
      });
    });

    it('builds FIXED_CHARGE extraction detail payloads with appliedFactor sale prices', () => {
      const result = buildFixedChargeExtractionPayloads(
        'evt-123',
        [
          {
            category: ConsumptionCategory.SERVICIO,
            itemName: 'Derecho de sala de emergencia',
            quantity: 1,
            unitCost: 30,
            medicalServiceId: 'srv-1',
          },
          {
            category: ConsumptionCategory.MATERIAL,
            itemName: 'Kit descartable básico',
            quantity: 1.5,
            unitCost: 10,
            medicalServiceId: null,
          },
        ],
        2.0,
      );

      expect(result.payloads).toEqual([
        {
          eventualityId: 'evt-123',
          medicalServiceId: 'srv-1',
          category: ConsumptionCategory.SERVICIO,
          itemName: 'Derecho de sala de emergencia',
          quantity: 1,
          unitCost: 30,
          totalCost: 30,
          calculatedSalePrice: 60,
          status: ExtractionStatus.ADDED,
          sourceType: ExtractionSourceType.FIXED_CHARGE,
        },
        {
          eventualityId: 'evt-123',
          medicalServiceId: null,
          category: ConsumptionCategory.MATERIAL,
          itemName: 'Kit descartable básico',
          quantity: 1.5,
          unitCost: 10,
          totalCost: 15,
          calculatedSalePrice: 30,
          status: ExtractionStatus.ADDED,
          sourceType: ExtractionSourceType.FIXED_CHARGE,
        },
      ]);
      expect(result.totalFixedCost).toBe(45);
      expect(result.totalFixedSalePrice).toBe(90);
    });
  });
});
