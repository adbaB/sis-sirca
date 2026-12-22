import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import {
  allocateFefoBatches,
  buildNormalizedIngredientsKey,
  classifyExpirationStatus,
  resolveConcentrationLabel,
  sanitizeActiveIngredients,
  type FefoBatchCandidate,
} from './inventory-domain.helper';
import {
  getVariantStockAlert,
  matchesProductSearch,
  matchesProductStockFilter,
  type SearchableProductShape,
} from './inventory-search.helper';

describe('inventory-domain.helper', () => {
  describe('sanitizeActiveIngredients', () => {
    it('debe limpiar espacios, descartar vacíos y deduplicar ignorando mayúsculas/acentos', () => {
      const result = sanitizeActiveIngredients([
        '  Amoxicilina  ',
        '',
        '   ',
        'Ácido Clavulánico',
        'amoxicilina',
        'acido clavulanico',
      ]);

      expect(result).toEqual(['Amoxicilina', 'Ácido Clavulánico']);
    });

    it('debe retornar arreglo vacío cuando recibe undefined o vacío', () => {
      expect(sanitizeActiveIngredients(undefined)).toEqual([]);
      expect(sanitizeActiveIngredients([])).toEqual([]);
    });
  });

  describe('buildNormalizedIngredientsKey', () => {
    it('debe generar la misma clave canónica sin importar orden, tildes o mayúsculas', () => {
      const keyA = buildNormalizedIngredientsKey(['Amoxicilina', 'Ácido Clavulánico']);
      const keyB = buildNormalizedIngredientsKey(['acido   clavulanico', 'AMOXICILINA']);

      expect(keyA).toBe('ACIDO CLAVULANICO|AMOXICILINA');
      expect(keyB).toBe('ACIDO CLAVULANICO|AMOXICILINA');
    });

    it('debe retornar null cuando no hay ingredientes válidos', () => {
      expect(buildNormalizedIngredientsKey([])).toBeNull();
      expect(buildNormalizedIngredientsKey(['   '])).toBeNull();
      expect(buildNormalizedIngredientsKey(undefined)).toBeNull();
    });
  });

  describe('resolveConcentrationLabel', () => {
    it('debe priorizar la concentración explícita si fue provista', () => {
      const label = resolveConcentrationLabel(' 875 mg / 125 mg ', [
        { ingredient: 'Amoxicilina', amount: '500 mg' },
      ]);
      expect(label).toBe('875 mg / 125 mg');
    });

    it('debe concatenar los montos de ingredientes combinados cuando no hay etiqueta explícita', () => {
      const label = resolveConcentrationLabel(null, [
        { ingredient: 'Amoxicilina', amount: '875 mg' },
        { ingredient: 'Ácido Clavulánico', amount: '125 mg' },
      ]);
      expect(label).toBe('875 mg / 125 mg');
    });

    it('debe retornar null cuando no hay concentración ni montos', () => {
      expect(resolveConcentrationLabel('', [])).toBeNull();
      expect(resolveConcentrationLabel(undefined, undefined)).toBeNull();
    });
  });

  describe('allocateFefoBatches', () => {
    const baseBatches: FefoBatchCandidate[] = [
      {
        id: 'batch-no-expiry',
        availableQuantity: 5,
        unitCost: 1.5,
        expirationDate: null,
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 'batch-later',
        availableQuantity: 10,
        unitCost: 2.0,
        expirationDate: '2027-12-31',
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-01-02T00:00:00Z'),
      },
      {
        id: 'batch-sooner',
        availableQuantity: 4,
        unitCost: 1.8,
        expirationDate: '2027-03-15',
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-02-01T00:00:00Z'),
      },
      {
        id: 'batch-quarantine',
        availableQuantity: 50,
        unitCost: 1.0,
        expirationDate: '2026-12-01',
        status: InventoryBatchStatus.QUARANTINE,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 'batch-depleted',
        availableQuantity: 0,
        unitCost: 1.0,
        expirationDate: '2026-12-01',
        status: InventoryBatchStatus.DEPLETED,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ];

    it('debe asignar en estricto orden FEFO (primero fecha más próxima, al final sin vencimiento)', () => {
      const allocations = allocateFefoBatches(baseBatches, 16);

      expect(allocations).toEqual([
        {
          batchId: 'batch-sooner',
          deductQuantity: 4,
          remainingInBatch: 0,
          unitCost: 1.8,
          unitCostBs: 0,
          exchangeRate: null,
        },
        {
          batchId: 'batch-later',
          deductQuantity: 10,
          remainingInBatch: 0,
          unitCost: 2.0,
          unitCostBs: 0,
          exchangeRate: null,
        },
        {
          batchId: 'batch-no-expiry',
          deductQuantity: 2,
          remainingInBatch: 3,
          unitCost: 1.5,
          unitCostBs: 0,
          exchangeRate: null,
        },
      ]);
    });

    it('debe desempatar lotes con misma fecha de vencimiento por createdAt ascendente', () => {
      const sameDateBatches: FefoBatchCandidate[] = [
        {
          id: 'b2',
          availableQuantity: 5,
          unitCost: 1,
          expirationDate: '2027-06-01',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-03-01T00:00:00Z'),
        },
        {
          id: 'b1',
          availableQuantity: 5,
          unitCost: 1,
          expirationDate: '2027-06-01',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ];

      const allocations = allocateFefoBatches(sameDateBatches, 6);
      expect(allocations).toEqual([
        {
          batchId: 'b1',
          deductQuantity: 5,
          remainingInBatch: 0,
          unitCost: 1,
          unitCostBs: 0,
          exchangeRate: null,
        },
        {
          batchId: 'b2',
          deductQuantity: 1,
          remainingInBatch: 4,
          unitCost: 1,
          unitCostBs: 0,
          exchangeRate: null,
        },
      ]);
    });

    it('debe lanzar InvalidDomainOperationException si el stock disponible es insuficiente', () => {
      expect(() => allocateFefoBatches(baseBatches, 25)).toThrow(InvalidDomainOperationException);
    });

    it('debe lanzar InvalidDomainOperationException si la cantidad solicitada es <= 0', () => {
      expect(() => allocateFefoBatches(baseBatches, 0)).toThrow(InvalidDomainOperationException);
      expect(() => allocateFefoBatches(baseBatches, -2)).toThrow(InvalidDomainOperationException);
    });

    it('debe excluir lotes vencidos por defecto (excludeExpired = true) pero permitir lotes que vencen hoy', () => {
      const refDate = new Date('2026-11-27T14:00:00Z');
      const mixedBatches: FefoBatchCandidate[] = [
        {
          id: 'batch-expired',
          availableQuantity: 20,
          unitCost: 1.0,
          expirationDate: '2026-11-26',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          id: 'batch-today',
          availableQuantity: 3,
          unitCost: 1.2,
          expirationDate: '2026-11-27',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-01-02T00:00:00Z'),
        },
        {
          id: 'batch-future',
          availableQuantity: 10,
          unitCost: 1.5,
          expirationDate: '2027-01-15',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-01-03T00:00:00Z'),
        },
      ];

      const allocations = allocateFefoBatches(mixedBatches, 5, { referenceDate: refDate });
      expect(allocations).toEqual([
        {
          batchId: 'batch-today',
          deductQuantity: 3,
          remainingInBatch: 0,
          unitCost: 1.2,
          unitCostBs: 0,
          exchangeRate: null,
        },
        {
          batchId: 'batch-future',
          deductQuantity: 2,
          remainingInBatch: 8,
          unitCost: 1.5,
          unitCostBs: 0,
          exchangeRate: null,
        },
      ]);

      expect(() => allocateFefoBatches([mixedBatches[0]], 5, { referenceDate: refDate })).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('debe permitir asignar lotes vencidos únicamente cuando excludeExpired es false (EXIT_EXPIRED)', () => {
      const refDate = new Date('2026-11-27T14:00:00Z');
      const expiredBatches: FefoBatchCandidate[] = [
        {
          id: 'batch-expired',
          availableQuantity: 12,
          unitCost: 1.0,
          expirationDate: '2026-11-26',
          status: InventoryBatchStatus.ACTIVE,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ];

      const allocations = allocateFefoBatches(expiredBatches, 5, {
        excludeExpired: false,
        referenceDate: refDate,
      });
      expect(allocations).toEqual([
        {
          batchId: 'batch-expired',
          deductQuantity: 5,
          remainingInBatch: 7,
          unitCost: 1.0,
          unitCostBs: 0,
          exchangeRate: null,
        },
      ]);
    });
  });

  describe('classifyExpirationStatus', () => {
    const ref = new Date('2026-11-23T12:00:00Z');

    it('debe retornar NO_EXPIRY cuando la fecha es nula o indefinida', () => {
      expect(classifyExpirationStatus(null, ref)).toBe('NO_EXPIRY');
      expect(classifyExpirationStatus(undefined, ref)).toBe('NO_EXPIRY');
    });

    it('debe retornar EXPIRED cuando la fecha es anterior al día de referencia', () => {
      expect(classifyExpirationStatus('2026-11-22', ref)).toBe('EXPIRED');
    });

    it('debe retornar EXPIRING_SOON cuando vence hoy o dentro de 60 días', () => {
      expect(classifyExpirationStatus('2026-11-23', ref)).toBe('EXPIRING_SOON');
      expect(classifyExpirationStatus('2027-01-22', ref)).toBe('EXPIRING_SOON');
    });

    it('debe retornar VALID cuando vence en más de 60 días', () => {
      expect(classifyExpirationStatus('2027-01-23', ref)).toBe('VALID');
    });
  });

  describe('getVariantStockAlert y filtros de producto', () => {
    it('debe clasificar OK, LOW_STOCK y OUT_OF_STOCK correctamente', () => {
      expect(getVariantStockAlert(0, 5)).toBe('OUT_OF_STOCK');
      expect(getVariantStockAlert(5, 5)).toBe('LOW_STOCK');
      expect(getVariantStockAlert(3, 5)).toBe('LOW_STOCK');
      expect(getVariantStockAlert(10, 5)).toBe('OK');
      expect(getVariantStockAlert(2, 0)).toBe('OK');
    });

    it('debe encontrar producto por ingrediente combinado, código alternativo o marca comercial del lote', () => {
      const product: SearchableProductShape = {
        code: 'MED-001',
        name: 'Amoxicilina + Ácido Clavulánico',
        activeIngredients: ['Amoxicilina', 'Ácido Clavulánico'],
        variants: [
          {
            sku: 'MED-001-875',
            alternativeCode: 'CLI-EXT-99',
            concentration: '875 mg / 125 mg',
            currentStock: 4,
            minStock: 10,
            isActive: true,
            batches: [{ commercialBrand: 'Augmentin', manufacturer: 'GSK' }],
          },
        ],
      };

      expect(matchesProductSearch(product, 'clavulanico')).toBe(true);
      expect(matchesProductSearch(product, 'cli-ext-99')).toBe(true);
      expect(matchesProductSearch(product, 'augmentin')).toBe(true);
      expect(matchesProductSearch(product, 'ibuprofeno')).toBe(false);
      expect(matchesProductStockFilter(product, 'LOW_STOCK')).toBe(true);
      expect(matchesProductStockFilter(product, 'OUT_OF_STOCK')).toBe(false);
    });
  });
});
