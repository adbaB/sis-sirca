import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryPeriodSnapshotService } from './inventory-period-snapshot.service';

describe('InventoryPeriodSnapshotService', () => {
  let service: InventoryPeriodSnapshotService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let snapTxRepo: {
    find: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let movTxRepo: {
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let leftJoinAndSelectSpy: ReturnType<typeof vi.fn>;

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

    snapTxRepo = {
      find: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue(undefined),
      upsert: vi.fn().mockResolvedValue(undefined),
      createQueryBuilder: vi.fn(),
    };
    leftJoinAndSelectSpy = vi.fn().mockReturnThis();
    movTxRepo = {
      createQueryBuilder: vi.fn(),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity?.name === 'InventoryPeriodSnapshot') return snapTxRepo;
      if (entity?.name === 'InventoryMovement') return movTxRepo;
      return snapTxRepo;
    });

    service = new InventoryPeriodSnapshotService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryPeriodSnapshotService>[0],
      snapTxRepo as unknown as ConstructorParameters<typeof InventoryPeriodSnapshotService>[1],
      movTxRepo as unknown as ConstructorParameters<typeof InventoryPeriodSnapshotService>[2],
    );
  });

  it('joins batch, deletes stale month rows, and upserts cost-layer closing balances', async () => {
    snapTxRepo.find.mockResolvedValueOnce([
      {
        warehouseId: 'wh-1',
        variantId: 'var-1',
        batchId: 'batch-1',
        batchNumber: 'LOT-001',
        layerUnitCostBs: 120,
        closingStock: 10,
        closingValueUsd: 20,
        closingValueBs: 1200,
        closingUnitCostBs: 120,
      },
      {
        warehouseId: 'wh-1',
        variantId: 'var-1',
        batchId: 'batch-old',
        batchNumber: 'LOT-OLD',
        layerUnitCostBs: 90,
        closingStock: 2,
        closingValueUsd: 3,
        closingValueBs: 180,
        closingUnitCostBs: 90,
      },
    ]);
    movTxRepo.createQueryBuilder.mockReturnValue({
      leftJoinAndSelect: leftJoinAndSelectSpy,
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        {
          id: 'mov-1',
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batch: { batchNumber: 'LOT-001' },
          movementType: InventoryMovementType.ENTRY_PURCHASE,
          quantity: 5,
          unitCost: 2,
          unitCostBs: 120,
          totalCostBs: 600,
        },
        {
          id: 'mov-2',
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batch: { batchNumber: 'LOT-001' },
          movementType: InventoryMovementType.TRANSFER_OUT,
          quantity: 3,
          unitCost: 2,
          unitCostBs: 120,
          totalCostBs: 360,
        },
        {
          id: 'mov-3',
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-old',
          batch: { batchNumber: 'LOT-OLD' },
          movementType: InventoryMovementType.EXIT_DISPENSATION,
          quantity: 2,
          unitCost: 1.5,
          unitCostBs: 90,
          totalCostBs: 180,
        },
      ]),
    });

    const count = await service.generateMonthSnapshot('2025-01');
    expect(count).toBe(1);
    expect(leftJoinAndSelectSpy).toHaveBeenCalledWith('m.batch', 'batch');
    expect(snapTxRepo.delete).toHaveBeenCalledWith({ periodMonth: '2025-01' });
    expect(snapTxRepo.upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          periodMonth: '2025-01',
          warehouseId: 'wh-1',
          variantId: 'var-1',
          batchId: 'batch-1',
          batchNumber: 'LOT-001',
          layerUnitCostBs: 120,
          closingStock: 12,
          closingValueUsd: 24,
          closingValueBs: 1440,
          closingUnitCostBs: 120,
        }),
      ],
      ['periodMonth', 'warehouseId', 'variantId', 'batchNumber', 'layerUnitCostBs'],
    );
  });

  it('skips snapshot generation when periodMonth is current or future open month', async () => {
    const count = await service.generateMonthSnapshot('2099-01');
    expect(count).toBe(0);
    expect(snapTxRepo.upsert).not.toHaveBeenCalled();
  });

  it('returns empty list when no snapshots and no movements exist during catch-up', async () => {
    snapTxRepo.createQueryBuilder.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ maxMonth: null }),
    });
    movTxRepo.createQueryBuilder.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ minDate: null }),
    });

    const generated = await service.ensureSnapshotsUpToMonth('2025-06');
    expect(generated).toEqual([]);
  });
});
