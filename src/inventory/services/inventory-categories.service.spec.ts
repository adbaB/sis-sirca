import { beforeEach, describe, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { UpdateInventoryCategoryDto } from '../dto/inventory-category.dto';
import { InventoryCategoryScope } from '../entities/inventory-category.entity';
import { InventoryCategoriesService } from './inventory-categories.service';

describe('InventoryCategoriesService', () => {
  let service: InventoryCategoriesService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let categoryRepo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    softRemove: ReturnType<typeof vi.fn>;
  };
  let productRepo: { count: ReturnType<typeof vi.fn> };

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

    categoryRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((payload) => payload),
      save: vi.fn(async (entity) => ({ id: 'cat-1', ...entity })),
      softRemove: vi.fn().mockResolvedValue(undefined),
    };
    productRepo = { count: vi.fn() };

    service = new InventoryCategoriesService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryCategoriesService>[0],
      categoryRepo as unknown as ConstructorParameters<typeof InventoryCategoriesService>[1],
      productRepo as unknown as ConstructorParameters<typeof InventoryCategoriesService>[2],
    );
  });

  it('debe autogenerar código correlativo CAT-001 cuando no se envía código manual', async () => {
    const catTxRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((payload) => payload),
      save: vi.fn(async (entity) => ({ id: 'cat-1', ...entity })),
    };
    const counterTxRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((c) => c),
      save: vi.fn(async (c) => c),
    };
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'SystemCounter') return counterTxRepo;
      return catTxRepo;
    });

    const created = await service.create({
      name: 'Antibióticos',
      typeScope: InventoryCategoryScope.MEDICAMENTO,
    });

    expect(created.code).toBe('CAT-001');
    expect(created.typeScope).toBe(InventoryCategoryScope.MEDICAMENTO);
  });

  it('debe lanzar EntityAlreadyExistsException si el código explícito ya está registrado', async () => {
    mockEm.getRepository.mockReturnValue({
      findOne: vi.fn().mockResolvedValue({ id: 'cat-existing', code: 'ANTIB' }),
    });

    await expect(service.create({ code: 'ANTIB', name: 'Antibióticos' })).rejects.toThrow(
      EntityAlreadyExistsException,
    );
  });

  it('debe lanzar EntityNotFoundException cuando no existe la categoría', async () => {
    categoryRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne('missing-id')).rejects.toThrow(EntityNotFoundException);
  });

  it('debe bloquear la eliminación si tiene productos asociados', async () => {
    categoryRepo.findOne.mockResolvedValue({ id: 'cat-1', name: 'Analgésicos' });
    productRepo.count.mockResolvedValue(3);

    await expect(service.remove('cat-1')).rejects.toThrow(InvalidDomainOperationException);
    expect(categoryRepo.softRemove).not.toHaveBeenCalled();
  });

  it('debe permitir soft-delete cuando no tiene productos asociados', async () => {
    const cat = { id: 'cat-1', name: 'Vacía' };
    categoryRepo.findOne.mockResolvedValue(cat);
    productRepo.count.mockResolvedValue(0);

    await service.remove('cat-1');
    expect(categoryRepo.softRemove).toHaveBeenCalledWith(cat);
  });

  it('debe permitir limpiar description a null al actualizar categoría y validar UpdateInventoryCategoryDto', async () => {
    const dto = plainToInstance(UpdateInventoryCategoryDto, { description: null });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);

    const existing = { id: 'cat-1', code: 'CAT-001', name: 'Analgésicos', description: 'Texto' };
    categoryRepo.findOne.mockResolvedValue(existing);

    const updated = await service.update('cat-1', dto);
    expect(updated.description).toBeNull();
  });
});
