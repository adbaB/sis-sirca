import { describe, expect, it } from 'vitest';
import type { InventoryBatch } from '../entities/inventory-batch.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  computeInventoryKpiSummary,
  getVariantStockAlert,
  matchesProductSearch,
  matchesProductStockFilter,
  normalizeSearchToken,
  type SearchableProductShape,
} from './inventory-search.helper';

describe('inventory-search.helper', () => {
  describe('normalizeSearchToken', () => {
    it('debe eliminar diacríticos, colapsar espacios y convertir a mayúsculas', () => {
      expect(normalizeSearchToken('  Ácido   Clavulánico  875mg ')).toBe('ACIDO CLAVULANICO 875MG');
      expect(normalizeSearchToken('')).toBe('');
    });
  });

  describe('getVariantStockAlert', () => {
    it('debe clasificar OUT_OF_STOCK, LOW_STOCK y OK correctamente', () => {
      expect(getVariantStockAlert(0, 10)).toBe('OUT_OF_STOCK');
      expect(getVariantStockAlert(-1, 5)).toBe('OUT_OF_STOCK');
      expect(getVariantStockAlert(5, 5)).toBe('LOW_STOCK');
      expect(getVariantStockAlert(2.5, 5)).toBe('LOW_STOCK');
      expect(getVariantStockAlert(6, 5)).toBe('OK');
      expect(getVariantStockAlert(3, 0)).toBe('OK');
    });
  });

  describe('matchesProductSearch', () => {
    const sampleProduct: SearchableProductShape = {
      code: 'MED-0010',
      name: 'Amoxicilina Trihidrato',
      activeIngredients: ['Amoxicilina'],
      variants: [
        {
          sku: 'MED-0010-500MG-01',
          alternativeCode: 'ALT-AMOX-500',
          barcode: '7591234567890',
          concentration: '500 mg',
          sizeOrGauge: 'Cápsula',
          currentStock: 10,
          minStock: 5,
          isActive: true,
          batches: [{ commercialBrand: 'Amoxival', manufacturer: 'Saval' }],
        },
      ],
    };

    it('debe retornar true cuando la búsqueda está vacía o indefinida', () => {
      expect(matchesProductSearch(sampleProduct, undefined)).toBe(true);
      expect(matchesProductSearch(sampleProduct, '   ')).toBe(true);
    });

    it('debe encontrar coincidencia por código, nombre, ingrediente, código alternativo, barcode, marca o fabricante', () => {
      expect(matchesProductSearch(sampleProduct, 'med-0010')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'trihidrato')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'amoxicilina')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'alt-amox')).toBe(true);
      expect(matchesProductSearch(sampleProduct, '759123456')).toBe(true);
      expect(matchesProductSearch(sampleProduct, '500 mg')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'amoxival')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'saval')).toBe(true);
      expect(matchesProductSearch(sampleProduct, 'ibuprofeno')).toBe(false);
    });
  });

  describe('matchesProductStockFilter', () => {
    const productWithInactiveZero: SearchableProductShape = {
      code: 'MAT-0001',
      name: 'Jeringa Descartable',
      variants: [
        {
          sku: 'MAT-0001-3ML-01',
          currentStock: 0,
          minStock: 10,
          isActive: false,
        },
        {
          sku: 'MAT-0001-5ML-01',
          currentStock: 8,
          minStock: 10,
          isActive: true,
        },
      ],
    };

    it('debe ignorar variantes inactivas al evaluar filtros de stock', () => {
      expect(matchesProductStockFilter(productWithInactiveZero, undefined)).toBe(true);
      expect(matchesProductStockFilter(productWithInactiveZero, 'ALL')).toBe(true);
      expect(matchesProductStockFilter(productWithInactiveZero, 'OUT_OF_STOCK')).toBe(false);
      expect(matchesProductStockFilter(productWithInactiveZero, 'LOW_STOCK')).toBe(true);
    });
  });

  describe('computeInventoryKpiSummary', () => {
    it('debe calcular KPIs de productos, tipos, stock bajo/agotado y lotes por vencer/vencidos', () => {
      const variants = [
        {
          id: 'v1',
          currentStock: 0,
          minStock: 10,
          product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
        },
        {
          id: 'v2',
          currentStock: 4,
          minStock: 5,
          product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
        },
        {
          id: 'v3',
          currentStock: 25,
          minStock: 5,
          product: { id: 'p2', productType: InventoryProductType.MATERIAL_MEDICO },
        },
      ] as unknown as InventoryProductVariant[];

      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      const farFuture = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

      const batches = [
        { id: 'b1', availableQuantity: 5, expirationDate: '2020-01-01' },
        { id: 'b2', availableQuantity: 0, expirationDate: '2020-01-01' },
        { id: 'b3', availableQuantity: 10, expirationDate: tomorrow },
        { id: 'b4', availableQuantity: 15, expirationDate: farFuture },
      ] as unknown as InventoryBatch[];

      const kpis = computeInventoryKpiSummary(variants, batches);

      expect(kpis).toEqual({
        totalProducts: 2,
        totalVariants: 3,
        medicationCount: 1,
        materialCount: 1,
        lowStockCount: 1,
        outOfStockCount: 1,
        expiringSoonBatchesCount: 1,
        expiredBatchesCount: 1,
      });
    });
  });
});
