import { describe, expect, it } from 'vitest';
import {
  buildAutoVariantSku,
  calculateLevenshteinSimilarity,
  convertBoxToMinimumUnit,
  findSimilarIngredients,
  generateNextSequentialCode,
  type ActiveIngredientCatalogItem,
} from './inventory-conversion.helper';

describe('inventory-conversion.helper', () => {
  describe('convertBoxToMinimumUnit', () => {
    it('debe dividir el costo de caja entre unidades y multiplicar cajas por unidades (caja x 20)', () => {
      const result = convertBoxToMinimumUnit({
        boxesCount: 4,
        unitsPerBox: 20,
        costPerBox: 10,
      });

      expect(result).toEqual({
        unitsPerBox: 20,
        totalUnits: 80,
        unitCost: 0.5,
      });
    });

    it('debe dividir correctamente caja de 10 y redondear dinero a 2 decimales', () => {
      const result = convertBoxToMinimumUnit({
        boxesCount: 3,
        unitsPerBox: 10,
        costPerBox: 12.35,
      });

      expect(result).toEqual({
        unitsPerBox: 10,
        totalUnits: 30,
        unitCost: 1.24,
      });
    });

    it('debe respetar cantidad y costo directo cuando no se compró por cajas', () => {
      const result = convertBoxToMinimumUnit({
        unitsPerBox: 1,
        directQuantity: 15,
        directUnitCost: 2.5,
      });

      expect(result).toEqual({
        unitsPerBox: 1,
        totalUnits: 15,
        unitCost: 2.5,
      });
    });
  });

  describe('calculateLevenshteinSimilarity & findSimilarIngredients', () => {
    const catalog: ActiveIngredientCatalogItem[] = [
      { id: '1', name: 'Amoxicilina', normalizedName: 'AMOXICILINA', aliases: [] },
      { id: '2', name: 'Acetaminofén', normalizedName: 'ACETAMINOFEN', aliases: ['PARACETAMOL'] },
      {
        id: '3',
        name: 'Ácido Clavulánico',
        normalizedName: 'ACIDO CLAVULANICO',
        aliases: ['CLAVULANATO'],
      },
    ];

    it('debe detectar coincidencia exacta incluyendo sinónimos/aliases y sin tildes', () => {
      const res = findSimilarIngredients('paracetamol', catalog);
      expect(res.isExactMatch).toBe(true);
      expect(res.exactItem?.name).toBe('Acetaminofén');

      const resAccent = findSimilarIngredients('Acido Clavulanico', catalog);
      expect(resAccent.isExactMatch).toBe(true);
      expect(resAccent.exactItem?.id).toBe('3');
    });

    it('debe sugerir principio activo oficial ante errores tipográficos', () => {
      expect(calculateLevenshteinSimilarity('Amoxisilna', 'Amoxicilina')).toBeGreaterThanOrEqual(
        0.72,
      );
      const res = findSimilarIngredients('Amoxisilna', catalog);
      expect(res.isExactMatch).toBe(false);
      expect(res.bestFuzzySuggestion?.item.name).toBe('Amoxicilina');
      expect(res.bestFuzzySuggestion?.matchType).toBe('FUZZY');
    });

    it('no debe sugerir coincidencias irrelevantes para palabras totalmente distintas', () => {
      const res = findSimilarIngredients('Zolpidem', catalog);
      expect(res.isExactMatch).toBe(false);
      expect(res.bestFuzzySuggestion).toBeNull();
    });
  });

  describe('generateNextSequentialCode & buildAutoVariantSku', () => {
    it('debe generar códigos correlativos formateados para medicamentos, materiales y categorías', () => {
      expect(generateNextSequentialCode('MED', 1, 4)).toBe('MED-0001');
      expect(generateNextSequentialCode('MAT', 24, 4)).toBe('MAT-0024');
      expect(generateNextSequentialCode('CAT', 3, 3)).toBe('CAT-003');
    });

    it('debe construir SKU automático combinando código maestro, especificación y secuencia', () => {
      expect(buildAutoVariantSku('MED-0001', 1, '875 mg / 125 mg')).toBe('MED-0001-875MG125MG-01');
      expect(buildAutoVariantSku('MAT-0003', 2, '18G')).toBe('MAT-0003-18G-02');
      expect(buildAutoVariantSku('MED-0002', 1, null)).toBe('MED-0002-V01');
    });
  });
});
