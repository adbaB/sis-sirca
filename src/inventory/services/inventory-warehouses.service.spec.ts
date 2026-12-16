import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { InventoryWarehouse } from '../entities/inventory-warehouse.entity';
import { InventoryWarehousesService } from './inventory-warehouses.service';

function makeWarehouse(overrides: Partial<InventoryWarehouse> = {}): InventoryWarehouse {
  return {
    id: 'wh-1',
    code: 'ALM-PRINCIPAL',
    name: 'Almacén Principal',
    description: 'Central',
    isDefault: true,
    allowsDispatch: true,
    allowsTreatmentApplication: false,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  };
}

describe('InventoryWarehousesService', () => {
  let service: InventoryWarehousesService;
  let warehouseRepo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    softRemove: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let batchRepo: { find: ReturnType<typeof vi.fn> };
  let dataSource: DataSource;

  beforeEach(() => {
    warehouseRepo = {
      find: vi.fn(),
      findOne: vi.fn(),
      create: vi.fn((x) => x),
      save: vi.fn(async (x) => ({ id: 'wh-new', ...x })),
      softRemove: vi.fn(async (x) => x),
      update: vi.fn(async () => ({ affected: 1 })),
    };
    batchRepo = {
      find: vi.fn(async () => []),
    };
    const em = {
      getRepository: vi.fn((entity) => {
        if (entity === InventoryWarehouse) return warehouseRepo;
        return batchRepo;
      }),
    };
    dataSource = {
      createQueryRunner: vi.fn(() => ({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        manager: em,
      })),
      getRepository: em.getRepository,
    } as unknown as DataSource;

    service = new InventoryWarehousesService(dataSource, warehouseRepo as unknown as never);
  });

  it('filters active warehouses by capability in findAll', async () => {
    const wh1 = makeWarehouse();
    const wh2 = makeWarehouse({
      id: 'wh-2',
      code: 'ALM-ENFERMERIA',
      name: 'Almacén de Enfermería',
      isDefault: false,
      allowsDispatch: false,
      allowsTreatmentApplication: true,
    });
    warehouseRepo.find.mockResolvedValue([wh1, wh2]);

    const dispatchOnly = await service.findAll({ capability: 'DISPATCH' });
    expect(dispatchOnly.map((w) => w.id)).toEqual(['wh-1']);

    const treatmentOnly = await service.findAll({ capability: 'TREATMENT_APPLICATION' });
    expect(treatmentOnly.map((w) => w.id)).toEqual(['wh-2']);
  });

  it('throws EntityAlreadyExistsException when creating duplicate code', async () => {
    warehouseRepo.findOne.mockResolvedValue(makeWarehouse());
    await expect(service.create({ code: 'ALM-PRINCIPAL', name: 'Duplicado' })).rejects.toThrow(
      EntityAlreadyExistsException,
    );
  });

  it('switches previous default warehouse atomically when creating a new default warehouse', async () => {
    warehouseRepo.findOne.mockResolvedValue(null);
    const created = await service.create({
      code: 'ALM-SEC',
      name: 'Almacén Secundario',
      isDefault: true,
      allowsDispatch: true,
    });

    expect(warehouseRepo.update).toHaveBeenCalledWith({ isDefault: true }, { isDefault: false });
    expect(created.isDefault).toBe(true);
    expect(created.isActive).toBe(true);
  });

  it('blocks disabling a warehouse with active stock', async () => {
    warehouseRepo.findOne.mockResolvedValue(
      makeWarehouse({ id: 'wh-2', code: 'ALM-ENFERMERIA', isDefault: false }),
    );
    batchRepo.find.mockResolvedValue([{ id: 'b-1', warehouseId: 'wh-2', availableQuantity: 8 }]);

    await expect(service.update('wh-2', { isActive: false })).rejects.toThrow(
      InvalidDomainOperationException,
    );
  });

  it('throws EntityNotFoundException on missing warehouse', async () => {
    warehouseRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne('missing-id')).rejects.toThrow(EntityNotFoundException);
  });

  it('blocks soft removing the default warehouse', async () => {
    warehouseRepo.findOne.mockResolvedValue(makeWarehouse({ isDefault: true }));
    await expect(service.remove('wh-1')).rejects.toThrow(InvalidDomainOperationException);
  });
});
