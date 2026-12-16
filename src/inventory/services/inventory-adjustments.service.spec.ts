import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityNotFoundException, InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryAdjustmentReasonCategory } from '../entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryAdjustmentsQueryService } from './inventory-adjustments-query.service';
import { InventoryAdjustmentsService } from './inventory-adjustments.service';

describe('InventoryAdjustmentsService', () => {
  let service: InventoryAdjustmentsService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let stockService: { deductStockFefoWithinTransaction: ReturnType<typeof vi.fn> };
  let docRepo: { createQueryBuilder: ReturnType<typeof vi.fn>; findOne: ReturnType<typeof vi.fn> };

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
    docRepo = { createQueryBuilder: vi.fn(), findOne: vi.fn() };
    const queryService = new InventoryAdjustmentsQueryService(
      docRepo as unknown as ConstructorParameters<typeof InventoryAdjustmentsQueryService>[0],
    );
    stockService = { deductStockFefoWithinTransaction: vi.fn() };

    service = new InventoryAdjustmentsService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryAdjustmentsService>[0],
      stockService as unknown as ConstructorParameters<typeof InventoryAdjustmentsService>[1],
      queryService,
    );
  });

  it('aplica ajuste positivo creando nuevo lote, movimiento ENTRY_ADJUSTMENT y código AJU-YYYY-0001', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-500', currentStock: 10, unitCost: 1.5 };
    const counter = { key: 'INV_ADJ_2026', value: 1 };
    const savedDocState: Record<string, unknown> = {};

    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const counterTxRepo = {
      findOne: vi.fn().mockResolvedValue(counter),
      create: vi.fn((c) => c),
      save: vi.fn(async (c) => c),
    };
    const docTxRepo = {
      findOne: vi
        .fn()
        .mockImplementation(
          async ({ where }: { where: { documentNumber?: string; id?: string } }) => {
            if (where.documentNumber) return null;
            return { id: 'doc-1', ...savedDocState, items: [] };
          },
        ),
      create: vi.fn((d) => ({ id: 'doc-1', ...d })),
      save: vi.fn(async (d) => {
        Object.assign(savedDocState, d);
        return d;
      }),
    };
    const batchTxRepo = {
      find: vi
        .fn()
        .mockResolvedValue([{ id: 'b-0', warehouseId: 'wh-principal', availableQuantity: 10 }]),
      create: vi.fn((b) => ({ id: 'batch-new', ...b })),
      save: vi.fn(async (b) => b),
    };
    const warehouseTxRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'wh-principal',
        code: 'ALM-PRINCIPAL',
        name: 'Almacén Principal',
        isDefault: true,
        isActive: true,
      }),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-1', ...m })),
      save: vi.fn(async (m) => m),
    };
    const itemTxRepo = {
      create: vi.fn((i) => ({ id: 'item-1', ...i })),
      save: vi.fn(async (i) => i),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'SystemCounter') return counterTxRepo;
      if (entity.name === 'InventoryAdjustmentDocument') return docTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      if (entity.name === 'InventoryMovement') return movementTxRepo;
      return itemTxRepo;
    });

    const doc = await service.createAndApplyAdjustment(
      {
        reasonCategory: InventoryAdjustmentReasonCategory.PHYSICAL_COUNT,
        reasonNotes: 'Conteo físico mensual de farmacia',
        items: [
          {
            variantId: 'var-1',
            direction: InventoryAdjustmentDirection.POSITIVE,
            physicalStock: 14,
            unitCost: 2.0,
            newBatchNumber: 'L-CONT-01',
          },
        ],
      },
      'user-1',
    );

    expect(doc.documentNumber).toMatch(/^AJU-\d{4}-0001$/);
    expect(variant.currentStock).toBe(14);
    expect(savedDocState.totalPositiveUnits).toBe(4);
    expect(savedDocState.totalNegativeUnits).toBe(0);
    expect(savedDocState.netCostImpact).toBe(8);
    expect(movementTxRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        movementType: InventoryMovementType.ENTRY_ADJUSTMENT,
        quantity: 4,
        stockBefore: 10,
        stockAfter: 14,
      }),
    );
  });

  it('aplica ajuste negativo FEFO generando un item por cada lote asignado', async () => {
    const variant = { id: 'var-2', sku: 'YEL-20G', currentStock: 10, unitCost: 1.0 };
    const counter = { key: 'INV_ADJ_2026', value: 2 };
    const savedDocState: Record<string, unknown> = {};

    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const counterTxRepo = {
      findOne: vi.fn().mockResolvedValue(counter),
      create: vi.fn((c) => c),
      save: vi.fn(async (c) => c),
    };
    const docTxRepo = {
      findOne: vi
        .fn()
        .mockImplementation(async ({ where }: { where: { documentNumber?: string } }) =>
          where.documentNumber ? null : { id: 'doc-2', ...savedDocState },
        ),
      create: vi.fn((d) => ({ id: 'doc-2', ...d })),
      save: vi.fn(async (d) => {
        Object.assign(savedDocState, d);
        return d;
      }),
    };
    const itemTxRepo = {
      create: vi.fn((i) => ({ id: `item-${i.batchId}`, ...i })),
      save: vi.fn(async (i) => i),
    };

    const batchTxRepo = {
      find: vi
        .fn()
        .mockResolvedValue([{ id: 'b-0', warehouseId: 'wh-principal', availableQuantity: 10 }]),
    };
    const warehouseTxRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'wh-principal',
        code: 'ALM-PRINCIPAL',
        name: 'Almacén Principal',
        isDefault: true,
        isActive: true,
      }),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'SystemCounter') return counterTxRepo;
      if (entity.name === 'InventoryAdjustmentDocument') return docTxRepo;
      return itemTxRepo;
    });

    stockService.deductStockFefoWithinTransaction.mockResolvedValue({
      variant: { ...variant, currentStock: 3 },
      movements: [
        { id: 'mov-a', batchId: 'b-1', quantity: 4, unitCost: 1.2 },
        { id: 'mov-b', batchId: 'b-2', quantity: 3, unitCost: 1.5 },
      ],
      weightedUnitCost: 1.33,
      totalCost: 9.3,
    });

    await service.createAndApplyAdjustment(
      {
        reasonCategory: InventoryAdjustmentReasonCategory.DAMAGE_LOSS,
        reasonNotes: 'Cajas dañadas por humedad',
        items: [
          {
            variantId: 'var-2',
            direction: InventoryAdjustmentDirection.NEGATIVE,
            physicalStock: 3,
          },
        ],
      },
      'user-1',
    );

    expect(itemTxRepo.save).toHaveBeenCalledTimes(2);
    expect(savedDocState.totalNegativeUnits).toBe(7);
    expect(savedDocState.netCostImpact).toBe(-9.3);
    expect(stockService.deductStockFefoWithinTransaction).toHaveBeenCalledWith(
      mockEm,
      expect.objectContaining({
        variantId: 'var-2',
        quantity: 7,
        movementType: InventoryMovementType.EXIT_ADJUSTMENT,
        excludeExpired: true,
      }),
    );
  });

  it('rechaza ajuste positivo sobre lote en cuarentena', async () => {
    const variant = { id: 'var-1', sku: 'MED-1', currentStock: 5, unitCost: 1 };
    const batch = {
      id: 'b-q',
      variantId: 'var-1',
      batchNumber: 'L-Q',
      status: InventoryBatchStatus.QUARANTINE,
      availableQuantity: 5,
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') {
        return {
          findOne: vi.fn().mockResolvedValue({
            id: 'wh-principal',
            code: 'ALM-PRINCIPAL',
            name: 'Almacén Principal',
            isDefault: true,
            isActive: true,
          }),
        };
      }
      if (entity.name === 'InventoryProductVariant')
        return { findOne: vi.fn().mockResolvedValue(variant) };
      if (entity.name === 'SystemCounter') {
        return {
          findOne: vi.fn().mockResolvedValue({ key: 'INV_ADJ_2026', value: 1 }),
          save: vi.fn(),
        };
      }
      if (entity.name === 'InventoryAdjustmentDocument') {
        return {
          findOne: vi.fn().mockResolvedValue(null),
          create: vi.fn((d) => ({ id: 'doc-3', ...d })),
          save: vi.fn(async (d) => d),
        };
      }
      if (entity.name === 'InventoryBatch') {
        return {
          find: vi
            .fn()
            .mockResolvedValue([{ id: 'b-q', warehouseId: 'wh-principal', availableQuantity: 5 }]),
          findOne: vi.fn().mockResolvedValue({ ...batch, warehouseId: 'wh-principal' }),
        };
      }
      return {};
    });

    await expect(
      service.createAndApplyAdjustment(
        {
          reasonCategory: InventoryAdjustmentReasonCategory.DATA_CORRECTION,
          reasonNotes: 'Corrección',
          items: [
            {
              variantId: 'var-1',
              batchId: 'b-q',
              direction: InventoryAdjustmentDirection.POSITIVE,
              physicalStock: 8,
            },
          ],
        },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('lanza EntityNotFoundException en findOne cuando el documento no existe', async () => {
    docRepo.findOne.mockResolvedValue(null);
    await expect(service.findOne('missing-id')).rejects.toThrow(EntityNotFoundException);
  });
});
