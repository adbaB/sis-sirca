import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { TreatmentApplicationMode } from '../entities/eventuality-treatment-item.entity';
import { validateAndNormalizeTreatmentItemsInTx } from './prescription-variant-guard.helper';

describe('prescription-variant-guard.helper', () => {
  const buildEm = (variants: Partial<InventoryProductVariant>[]) =>
    ({
      getRepository: vi.fn((entity: unknown) => {
        if (entity === InventoryProductVariant) {
          return { find: vi.fn().mockResolvedValue(variants) };
        }
        return { find: vi.fn().mockResolvedValue([]) };
      }),
    }) as unknown as EntityManager;

  it('rejects MATERIAL_MEDICO variants in medical prescriptions', async () => {
    const em = buildEm([
      {
        id: 'var-mat-1',
        isActive: true,
        presentation: 'Unidad',
        administrationRoute: null,
        product: {
          name: 'Jeringa 5cc',
          productType: InventoryProductType.MATERIAL_MEDICO,
        } as never,
      },
    ]);

    await expect(
      validateAndNormalizeTreatmentItemsInTx(em, [
        {
          medicationName: 'Jeringa 5cc',
          dosage: '1',
          frequency: 'Única',
          duration: '1 día',
          inventoryVariantId: 'var-mat-1',
          applicationMode: TreatmentApplicationMode.AMBULATORY_RECIPE,
        },
      ]),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('requires inventoryVariantId for NURSING_ORDER and enforces catalog name/presentation/route', async () => {
    const emEmpty = buildEm([]);
    await expect(
      validateAndNormalizeTreatmentItemsInTx(emEmpty, [
        {
          medicationName: 'Acetaminofen',
          dosage: '500mg',
          frequency: 'Cada 8 horas',
          duration: 'Por 3 días',
          inventoryVariantId: null,
          applicationMode: TreatmentApplicationMode.NURSING_ORDER,
          quantityRequested: 1,
        },
      ]),
    ).rejects.toThrow(InvalidDomainOperationException);

    const emMed = buildEm([
      {
        id: 'var-med-1',
        isActive: true,
        concentration: '1g',
        presentation: 'Ampolla',
        administrationRoute: 'Endovenosa',
        product: {
          name: 'Ceftriaxona',
          productType: InventoryProductType.MEDICAMENTO,
        } as never,
      },
    ]);

    const normalized = await validateAndNormalizeTreatmentItemsInTx(emMed, [
      {
        medicationName: 'Nombre manipulado',
        presentation: 'Otra',
        administrationRoute: 'Oral',
        dosage: '1g',
        frequency: 'Cada 12 horas',
        duration: 'Por 5 días',
        inventoryVariantId: 'var-med-1',
        applicationMode: TreatmentApplicationMode.NURSING_ORDER,
        quantityRequested: 2,
      },
    ]);

    expect(normalized[0].medicationName).toBe('Ceftriaxona 1g');
    expect(normalized[0].presentation).toBe('Ampolla');
    expect(normalized[0].administrationRoute).toBe('Endovenosa');
    expect(normalized[0].dosage).toBeNull();
    expect(normalized[0].frequency).toBeNull();
    expect(normalized[0].duration).toBeNull();
  });

  it('allows NURSING_ORDER without dosage, frequency or duration', async () => {
    const emMed = buildEm([
      {
        id: 'var-med-2',
        isActive: true,
        concentration: '75mg',
        presentation: 'Ampolla',
        administrationRoute: 'Intramuscular',
        product: {
          name: 'Diclofenac',
          productType: InventoryProductType.MEDICAMENTO,
        } as never,
      },
    ]);

    const normalized = await validateAndNormalizeTreatmentItemsInTx(emMed, [
      {
        medicationName: 'Diclofenac 75mg',
        inventoryVariantId: 'var-med-2',
        applicationMode: TreatmentApplicationMode.NURSING_ORDER,
        quantityRequested: 1,
      },
    ]);

    expect(normalized[0].medicationName).toBe('Diclofenac 75mg');
    expect(normalized[0].dosage).toBeNull();
    expect(normalized[0].frequency).toBeNull();
    expect(normalized[0].duration).toBeNull();
  });

  it('rejects AMBULATORY_RECIPE items missing dosage, frequency or duration', async () => {
    const em = buildEm([]);
    await expect(
      validateAndNormalizeTreatmentItemsInTx(em, [
        {
          medicationName: 'Ibuprofeno 400mg',
          dosage: '',
          frequency: 'Cada 8 horas',
          duration: 'Por 5 días',
          applicationMode: TreatmentApplicationMode.AMBULATORY_RECIPE,
        },
      ]),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('allows free-text AMBULATORY_RECIPE items without inventoryVariantId', async () => {
    const em = buildEm([]);
    const normalized = await validateAndNormalizeTreatmentItemsInTx(em, [
      {
        medicationName: 'Ibuprofeno 400mg',
        presentation: 'Tabletas',
        administrationRoute: 'Vía oral',
        dosage: '1 tableta',
        frequency: 'Cada 8 horas',
        duration: 'Por 5 días',
        inventoryVariantId: null,
        applicationMode: TreatmentApplicationMode.AMBULATORY_RECIPE,
      },
    ]);

    expect(normalized[0].medicationName).toBe('Ibuprofeno 400mg');
    expect(normalized[0].inventoryVariantId).toBeUndefined();
  });
});
