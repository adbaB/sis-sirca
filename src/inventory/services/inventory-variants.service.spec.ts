import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EntityAlreadyExistsException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryVariantsService } from './inventory-variants.service';

describe('InventoryVariantsService', () => {
  let service: InventoryVariantsService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let variantRepo: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    softRemove: ReturnType<typeof vi.fn>;
  };
  let stockService: { registerBatchEntry: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockEm = { getRepository: vi.fn() };
    const mockQr = {
      manager: mockEm,
      isTransactionActive: false,
      connect: vi.fn().mockResolvedValue(undefined),
      startTransaction: vi.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = true;
      }),
      commitTransaction: vi.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      rollbackTransaction: vi.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      release: vi.fn().mockResolvedValue(undefined),
    };
    const mockDataSource = {
      manager: mockEm,
      createQueryRunner: vi.fn().mockReturnValue(mockQr),
    };

    variantRepo = {
      findOne: vi.fn(),
      save: vi.fn(async (v) => v),
      softRemove: vi.fn().mockResolvedValue(undefined),
    };
    stockService = { registerBatchEntry: vi.fn().mockResolvedValue({ id: 'batch-1' }) };

    service = new InventoryVariantsService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryVariantsService>[0],
      variantRepo as unknown as ConstructorParameters<typeof InventoryVariantsService>[1],
      stockService as unknown as ConstructorParameters<typeof InventoryVariantsService>[2],
    );
  });

  it('debe agregar una variante con SKU automático, conversión de caja a unidad mínima y lote inicial', async () => {
    const prodTxRepo = { findOne: vi.fn().mockResolvedValue({ id: 'prod-1', code: 'MED-0001' }) };
    const varTxRepo = {
      find: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findOne: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'var-1',
        sku: 'MED-0001-875MG125MG-01',
        concentration: '875 mg / 125 mg',
        unitsPerBox: 20,
        unitCost: 0.5,
      }),
      create: vi.fn((v) => ({ id: 'var-1', ...v })),
      save: vi.fn(async (v) => v),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProduct') return prodTxRepo;
      return varTxRepo;
    });

    const result = await service.addVariant(
      'prod-1',
      {
        alternativeCode: 'CLI-875',
        ingredientConcentrations: [
          { ingredient: 'Amoxicilina', amount: '875 mg' },
          { ingredient: 'Ácido Clavulánico', amount: '125 mg' },
        ],
        unitOfMeasure: 'TABLETA',
        unitsPerBox: 20,
        boxCost: 10,
        initialBatch: {
          batchNumber: 'AUG-01',
          commercialBrand: 'Augmentin',
          boxesCount: 3,
        },
      },
      'user-1',
    );

    expect(result.concentration).toBe('875 mg / 125 mg');
    expect(varTxRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sku: 'MED-0001-875MG125MG-01',
        unitsPerBox: 20,
        unitCost: 0.5,
      }),
    );
    expect(stockService.registerBatchEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        variantId: 'var-1',
        commercialBrand: 'Augmentin',
        boxesCount: 3,
        unitsPerBox: 20,
        costPerBox: 10,
        unitCost: 0.5,
      }),
      'user-1',
      InventoryMovementType.ENTRY_INITIAL,
    );
  });

  it('debe rechazar SKUs duplicados en la misma solicitud o ya existentes', async () => {
    await expect(service.assertUniqueSkus(mockEm as never, ['SKU-1', 'SKU-1'])).rejects.toThrow(
      InvalidDomainOperationException,
    );

    mockEm.getRepository.mockReturnValue({
      find: vi.fn().mockResolvedValue([{ sku: 'SKU-EXISTE' }]),
    });
    await expect(service.assertUniqueSkus(mockEm as never, ['SKU-EXISTE'])).rejects.toThrow(
      EntityAlreadyExistsException,
    );
  });

  it('debe recalcular concentration al actualizar ingredientConcentrations', async () => {
    variantRepo.findOne.mockResolvedValue({
      id: 'var-1',
      sku: 'AMOX-875',
      concentration: '500 mg / 125 mg',
    });

    const updated = await service.updateVariant('var-1', {
      ingredientConcentrations: [
        { ingredient: 'Amoxicilina', amount: '875 mg' },
        { ingredient: 'Ácido Clavulánico', amount: '125 mg' },
      ],
    });

    expect(updated.concentration).toBe('875 mg / 125 mg');
  });

  it('debe impedir eliminar una variante que aún posee stock disponible', async () => {
    variantRepo.findOne.mockResolvedValue({ id: 'var-1', sku: 'SKU-1', currentStock: 12 });

    await expect(service.removeVariant('var-1')).rejects.toThrow(InvalidDomainOperationException);
    expect(variantRepo.softRemove).not.toHaveBeenCalled();
  });

  it('no debe sobreescribir initialBatch.unitCost con dto.boxCost cuando unitCost fue provisto explícitamente', async () => {
    const prodTxRepo = { findOne: vi.fn().mockResolvedValue({ id: 'prod-1', code: 'MED-0002' }) };
    const varTxRepo = {
      find: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      findOne: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'var-2',
        sku: 'MED-0002-V01',
        unitsPerBox: 10,
        unitCost: 1.0,
      }),
      create: vi.fn((v) => ({ id: 'var-2', ...v })),
      save: vi.fn(async (v) => v),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProduct') return prodTxRepo;
      return varTxRepo;
    });

    await service.addVariant(
      'prod-1',
      {
        unitOfMeasure: 'TABLETA',
        unitsPerBox: 10,
        boxCost: 10,
        initialBatch: {
          batchNumber: 'L-EXPLICIT-COST',
          quantity: 10,
          unitCost: 0.8,
        },
      },
      'user-1',
    );

    expect(stockService.registerBatchEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        variantId: 'var-2',
        costPerBox: undefined,
        unitCost: 0.8,
      }),
      'user-1',
      InventoryMovementType.ENTRY_INITIAL,
    );
  });
});
