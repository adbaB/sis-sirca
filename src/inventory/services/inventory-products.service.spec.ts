import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EntityAlreadyExistsException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { InventoryProductsService } from './inventory-products.service';

describe('InventoryProductsService', () => {
  let service: InventoryProductsService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let productRepo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    softRemove: ReturnType<typeof vi.fn>;
  };
  let variantRepo: { softRemove: ReturnType<typeof vi.fn> };
  let categoryRepo: { findOne: ReturnType<typeof vi.fn> };
  let variantsService: {
    assertUniqueSkus: ReturnType<typeof vi.fn>;
    createVariantInternal: ReturnType<typeof vi.fn>;
  };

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

    productRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      save: vi.fn(async (p) => p),
      softRemove: vi.fn().mockResolvedValue(undefined),
    };
    variantRepo = { softRemove: vi.fn().mockResolvedValue(undefined) };
    categoryRepo = { findOne: vi.fn() };
    variantsService = {
      assertUniqueSkus: vi.fn().mockResolvedValue(undefined),
      createVariantInternal: vi.fn().mockResolvedValue({ id: 'var-1' }),
    };

    service = new InventoryProductsService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryProductsService>[0],
      productRepo as unknown as ConstructorParameters<typeof InventoryProductsService>[1],
      variantRepo as unknown as ConstructorParameters<typeof InventoryProductsService>[2],
      categoryRepo as unknown as ConstructorParameters<typeof InventoryProductsService>[3],
      variantsService as unknown as ConstructorParameters<typeof InventoryProductsService>[4],
    );
  });

  it('debe autogenerar código correlativo MED-0001 cuando no se envía código manual', async () => {
    const catTxRepo = { findOne: vi.fn().mockResolvedValue({ id: 'cat-1' }) };
    const counterTxRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((c) => c),
      save: vi.fn(async (c) => c),
    };
    const prodTxRepo = {
      findOne: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'prod-1',
        code: 'MED-0001',
        normalizedIngredientsKey: 'ACIDO CLAVULANICO|AMOXICILINA',
      }),
      create: vi.fn((p) => ({ id: 'prod-1', ...p })),
      save: vi.fn(async (p) => p),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryCategory') return catTxRepo;
      if (entity.name === 'SystemCounter') return counterTxRepo;
      return prodTxRepo;
    });

    const result = await service.createProduct(
      {
        name: 'Amoxicilina + Ácido Clavulánico',
        productType: InventoryProductType.MEDICAMENTO,
        categoryId: 'cat-1',
        activeIngredients: ['Amoxicilina', 'Ácido Clavulánico'],
        variants: [{ unitOfMeasure: 'TABLETA' }],
      },
      'user-admin',
    );

    expect(result.code).toBe('MED-0001');
    expect(result.normalizedIngredientsKey).toBe('ACIDO CLAVULANICO|AMOXICILINA');
    expect(variantsService.assertUniqueSkus).toHaveBeenCalledWith(mockEm, []);
    expect(variantsService.createVariantInternal).toHaveBeenCalledWith(
      mockEm,
      'prod-1',
      { unitOfMeasure: 'TABLETA' },
      'user-admin',
      'MED-0001',
      1,
    );
  });

  it('debe rechazar creación si el código de producto ya existe', async () => {
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryCategory') {
        return { findOne: vi.fn().mockResolvedValue({ id: 'cat-1' }) };
      }
      return { findOne: vi.fn().mockResolvedValue({ id: 'existing' }) };
    });

    await expect(
      service.createProduct({
        code: 'MED-EXISTE',
        name: 'Existente',
        productType: InventoryProductType.MATERIAL_MEDICO,
        categoryId: 'cat-1',
        variants: [{ sku: 'SKU-1', unitOfMeasure: 'UNIDAD' }],
      }),
    ).rejects.toThrow(EntityAlreadyExistsException);
  });

  it('debe recalcular normalizedIngredientsKey al actualizar ingredientes del producto', async () => {
    const existing = {
      id: 'prod-1',
      code: 'MED-1',
      name: 'Combinado',
      categoryId: 'cat-1',
      activeIngredients: ['Amoxicilina'],
      normalizedIngredientsKey: 'AMOXICILINA',
      variants: [],
    };
    productRepo.findOne.mockResolvedValue(existing);

    const updated = await service.updateProduct('prod-1', {
      activeIngredients: ['Ácido Clavulánico', 'Amoxicilina'],
    });

    expect(updated.normalizedIngredientsKey).toBe('ACIDO CLAVULANICO|AMOXICILINA');
    expect(productRepo.save).toHaveBeenCalledTimes(1);
  });

  it('debe impedir eliminar producto si alguna variante tiene stock disponible', async () => {
    const prodTxRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'prod-1',
        name: 'Acetaminofén',
        variants: [{ id: 'v1', currentStock: 5 }],
      }),
      softRemove: vi.fn(),
    };
    const varTxRepo = { softRemove: vi.fn() };
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return varTxRepo;
      return prodTxRepo;
    });

    await expect(service.removeProduct('prod-1')).rejects.toThrow(InvalidDomainOperationException);
    expect(prodTxRepo.softRemove).not.toHaveBeenCalled();
    expect(varTxRepo.softRemove).not.toHaveBeenCalled();
  });

  it('debe hacer soft-remove transaccional de variantes y producto cuando el stock es cero', async () => {
    const product = {
      id: 'prod-1',
      name: 'Acetaminofén',
      variants: [{ id: 'v1', currentStock: 0 }],
    };
    const prodTxRepo = {
      findOne: vi.fn().mockResolvedValue(product),
      softRemove: vi.fn().mockResolvedValue(undefined),
    };
    const varTxRepo = { softRemove: vi.fn().mockResolvedValue(undefined) };
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return varTxRepo;
      return prodTxRepo;
    });

    await service.removeProduct('prod-1');

    expect(varTxRepo.softRemove).toHaveBeenCalledWith(product.variants);
    expect(prodTxRepo.softRemove).toHaveBeenCalledWith(product);
  });
});
