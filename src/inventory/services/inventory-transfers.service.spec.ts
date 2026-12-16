import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryTransfersQueryService } from './inventory-transfers-query.service';
import { InventoryTransfersService } from './inventory-transfers.service';

const whSource = {
  id: 'wh-1',
  code: 'ALM-PRINCIPAL',
  name: 'Almacén Principal',
  isDefault: true,
  allowsDispatch: true,
  allowsTreatmentApplication: false,
  isActive: true,
};

const whDest = {
  id: 'wh-2',
  code: 'ALM-ENFERMERIA',
  name: 'Almacén de Enfermería',
  isDefault: false,
  allowsDispatch: false,
  allowsTreatmentApplication: true,
  isActive: true,
};

describe('InventoryTransfersService', () => {
  let service: InventoryTransfersService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let transferRepo: {
    findOne: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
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
    const dataSource = {
      manager: mockEm,
      createQueryRunner: vi.fn().mockReturnValue(mockQr),
    } as unknown as DataSource;

    transferRepo = { findOne: vi.fn(), createQueryBuilder: vi.fn() };
    const queryService = new InventoryTransfersQueryService(transferRepo as unknown as never);
    service = new InventoryTransfersService(dataSource, queryService);
  });

  it('rejects transfer when sourceWarehouseId equals destinationWarehouseId', async () => {
    await expect(
      service.executeTransfer(
        {
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-1',
          items: [{ variantId: 'var-1', quantity: 5 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('executes atomic FEFO transfer cloning batch to destination while preserving consolidated variant stock', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-500', currentStock: 20, unitCost: 2.0 };
    const srcBatch = {
      id: 'b-src',
      variantId: 'var-1',
      warehouseId: 'wh-1',
      batchNumber: 'LOT-A1',
      commercialBrand: 'Genfar',
      manufacturer: 'Lab X',
      expirationDate: '2028-06-01',
      initialQuantity: 20,
      availableQuantity: 20,
      unitCost: 2.0,
      supplierName: 'Prov',
      invoiceReference: 'INV-1',
      status: InventoryBatchStatus.ACTIVE,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const savedTransferState: Record<string, unknown> = {};
    const createdMovements: Array<Record<string, unknown>> = [];

    const warehouseTxRepo = {
      findOne: vi.fn().mockImplementation(async ({ where }: { where: { id?: string } }) => {
        if (where.id === 'wh-1') return whSource;
        if (where.id === 'wh-2') return whDest;
        return null;
      }),
    };
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
    };
    const counterTxRepo = {
      findOne: vi.fn().mockResolvedValue({ key: 'INV_TRF_2026', value: 1 }),
      create: vi.fn((c) => c),
      save: vi.fn(async (c) => c),
    };
    const transferTxRepo = {
      findOne: vi
        .fn()
        .mockImplementation(async ({ where }: { where: { transferNumber?: string } }) =>
          where.transferNumber ? null : { id: 'trf-1', ...savedTransferState, items: [] },
        ),
      create: vi.fn((t) => ({ id: 'trf-1', ...t })),
      save: vi.fn(async (t) => {
        Object.assign(savedTransferState, t);
        return t;
      }),
    };
    const batchTxRepo = {
      find: vi
        .fn()
        .mockImplementation(async ({ where }: { where: { warehouseId: string } }) =>
          where.warehouseId === 'wh-1' ? [srcBatch] : [],
        ),
      findOne: vi.fn().mockResolvedValue(null),
      createQueryBuilder: vi.fn(() => ({
        setLock: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(null),
      })),
      create: vi.fn((b) => ({ id: 'b-dest', ...b })),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: `mov-${createdMovements.length + 1}`, ...m })),
      save: vi.fn(async (m) => {
        createdMovements.push(m);
        return m;
      }),
    };
    const itemTxRepo = {
      create: vi.fn((i) => ({ id: 'trf-item-1', ...i })),
      save: vi.fn(async (i) => i),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'SystemCounter') return counterTxRepo;
      if (entity.name === 'InventoryTransfer') return transferTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      if (entity.name === 'InventoryMovement') return movementTxRepo;
      return itemTxRepo;
    });

    const result = await service.executeTransfer(
      {
        sourceWarehouseId: 'wh-1',
        destinationWarehouseId: 'wh-2',
        notes: 'Reposición enfermería',
        items: [{ variantId: 'var-1', quantity: 6 }],
      },
      'user-1',
    );

    expect(result.transferNumber).toMatch(/^TRF-\d{4}-0001$/);
    expect(srcBatch.availableQuantity).toBe(14);
    expect(variant.currentStock).toBe(20); // Consolidated global stock preserved!
    expect(savedTransferState.totalUnits).toBe(6);
    expect(savedTransferState.totalCost).toBe(12);
    expect(createdMovements).toHaveLength(2);
    expect(createdMovements[0]).toMatchObject({
      warehouseId: 'wh-1',
      movementType: InventoryMovementType.TRANSFER_OUT,
      quantity: 6,
      stockBefore: 20,
      stockAfter: 14,
    });
    expect(createdMovements[1]).toMatchObject({
      warehouseId: 'wh-2',
      movementType: InventoryMovementType.TRANSFER_IN,
      quantity: 6,
      stockBefore: 0,
      stockAfter: 6,
    });
  });

  it('throws InvalidDomainOperationException when source warehouse lacks enough stock', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-500', currentStock: 20, unitCost: 2.0 };
    const srcBatch = {
      id: 'b-src',
      variantId: 'var-1',
      warehouseId: 'wh-1',
      batchNumber: 'LOT-A1',
      availableQuantity: 3,
      unitCost: 2.0,
      status: InventoryBatchStatus.ACTIVE,
      createdAt: new Date(),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') {
        return {
          findOne: vi
            .fn()
            .mockImplementation(async ({ where }: { where: { id?: string } }) =>
              where.id === 'wh-1' ? whSource : whDest,
            ),
        };
      }
      if (entity.name === 'InventoryProductVariant')
        return { findOne: vi.fn().mockResolvedValue(variant) };
      if (entity.name === 'SystemCounter') {
        return {
          findOne: vi.fn().mockResolvedValue({ key: 'INV_TRF_2026', value: 1 }),
          save: vi.fn(),
        };
      }
      if (entity.name === 'InventoryTransfer') {
        return {
          findOne: vi.fn().mockResolvedValue(null),
          create: vi.fn((t) => ({ id: 'trf-2', ...t })),
          save: vi.fn(async (t) => t),
        };
      }
      if (entity.name === 'InventoryBatch') return { find: vi.fn().mockResolvedValue([srcBatch]) };
      return {};
    });

    await expect(
      service.executeTransfer(
        {
          sourceWarehouseId: 'wh-1',
          destinationWarehouseId: 'wh-2',
          items: [{ variantId: 'var-1', quantity: 5 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });
});
