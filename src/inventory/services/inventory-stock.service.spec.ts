import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { InventoryStockService } from './inventory-stock.service';

describe('InventoryStockService', () => {
  let service: InventoryStockService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let variantRepo: { find: ReturnType<typeof vi.fn> };
  let batchRepo: { find: ReturnType<typeof vi.fn> };
  let movementRepo: { find: ReturnType<typeof vi.fn> };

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

    variantRepo = { find: vi.fn() };
    batchRepo = { find: vi.fn() };
    movementRepo = { find: vi.fn() };

    service = new InventoryStockService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryStockService>[0],
      variantRepo as unknown as ConstructorParameters<typeof InventoryStockService>[1],
      batchRepo as unknown as ConstructorParameters<typeof InventoryStockService>[2],
      movementRepo as unknown as ConstructorParameters<typeof InventoryStockService>[3],
    );
  });

  it('debe registrar entrada de lote con marca comercial, actualizar stock y generar movimiento Kardex', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-875', currentStock: 10, unitCost: 1.5 };
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      create: vi.fn((b) => ({ id: 'batch-new', ...b })),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-1', ...m })),
      save: vi.fn(async (m) => m),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    const batch = await service.registerBatchEntry(
      {
        variantId: 'var-1',
        batchNumber: 'L-2026-01',
        commercialBrand: 'Augmentin',
        manufacturer: 'GSK',
        expirationDate: '2027-10-01',
        quantity: 20,
        unitCost: 2.25,
        supplierName: 'Droguería Central',
      },
      'user-1',
    );

    expect(batch.commercialBrand).toBe('Augmentin');
    expect(variantTxRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'var-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(variant.currentStock).toBe(30);
    expect(variant.unitCost).toBe(2.25);
    expect(movementTxRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        movementType: InventoryMovementType.ENTRY_PURCHASE,
        quantity: 20,
        stockBefore: 10,
        stockAfter: 30,
        performedByUserId: 'user-1',
      }),
    );
  });

  it('debe convertir cajas por unidades por caja al ingresar lote (3 cajas x 20 = 60, costo caja $10 -> $0.50)', async () => {
    const variant = {
      id: 'var-1',
      sku: 'MED-0001-500MG-01',
      currentStock: 0,
      unitCost: 0,
      unitsPerBox: 20,
      unitOfMeasure: 'TABLETA',
    };
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      create: vi.fn((b) => ({ id: 'batch-box', ...b })),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-box', ...m })),
      save: vi.fn(async (m) => m),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    const batch = await service.registerBatchEntry(
      {
        variantId: 'var-1',
        batchNumber: 'L-CAJA-01',
        boxesCount: 3,
        unitsPerBox: 20,
        costPerBox: 10,
      },
      'user-1',
    );

    expect(batch.initialQuantity).toBe(60);
    expect(batch.unitCost).toBe(0.5);
    expect(variant.currentStock).toBe(60);
    expect(variant.unitCost).toBe(0.5);
  });

  it('debe descontar stock en orden FEFO entre múltiples lotes y marcar lote agotado como DEPLETED', async () => {
    const variant = { id: 'var-1', sku: 'ACET-500', currentStock: 15 };
    const batches = [
      {
        id: 'b-later',
        variantId: 'var-1',
        batchNumber: 'L-LATER',
        availableQuantity: 10,
        unitCost: 0.2,
        expirationDate: '2028-01-01',
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 'b-soon',
        variantId: 'var-1',
        batchNumber: 'L-SOON',
        availableQuantity: 5,
        unitCost: 0.15,
        expirationDate: '2027-02-01',
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-02-01T00:00:00Z'),
      },
    ];

    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      find: vi.fn().mockResolvedValue(batches),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => m),
      save: vi.fn(async (m) => m),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    const movements = await service.registerStockExit(
      {
        variantId: 'var-1',
        movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
        quantity: 8,
        reasonOrNotes: 'Aplicación a paciente en consultorio',
      },
      'nurse-1',
    );

    expect(movements).toHaveLength(2);
    expect(variantTxRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'var-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(batchTxRepo.find).toHaveBeenCalledWith({
      where: { variantId: 'var-1', status: InventoryBatchStatus.ACTIVE },
      lock: { mode: 'pessimistic_write' },
    });
    expect(batches[1].status).toBe(InventoryBatchStatus.DEPLETED);
    expect(batches[1].availableQuantity).toBe(0);
    expect(batches[0].availableQuantity).toBe(7);
    expect(variant.currentStock).toBe(7);
    expect(movements[0].stockBefore).toBe(15);
    expect(movements[0].stockAfter).toBe(10);
    expect(movements[1].stockBefore).toBe(10);
    expect(movements[1].stockAfter).toBe(7);
  });

  it('debe lanzar error si se intenta egresar de un lote que no está ACTIVE', async () => {
    const variant = { id: 'var-1', sku: 'ACET-500', currentStock: 10 };
    const batch = {
      id: 'b-quarantine',
      variantId: 'var-1',
      batchNumber: 'L-Q',
      status: InventoryBatchStatus.QUARANTINE,
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') {
        return { findOne: vi.fn().mockResolvedValue(variant) };
      }
      return { findOne: vi.fn().mockResolvedValue(batch) };
    });

    await expect(
      service.registerStockExit({
        variantId: 'var-1',
        batchId: 'b-quarantine',
        movementType: InventoryMovementType.EXIT_ADJUSTMENT,
        quantity: 2,
        reasonOrNotes: 'Ajuste',
      }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('debe calcular KPIs de productos, alertas de stock y vencimientos', async () => {
    variantRepo.find.mockResolvedValue([
      {
        id: 'v1',
        currentStock: 0,
        minStock: 10,
        product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
      },
      {
        id: 'v2',
        currentStock: 3,
        minStock: 5,
        product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
      },
      {
        id: 'v3',
        currentStock: 50,
        minStock: 10,
        product: { id: 'p2', productType: InventoryProductType.MATERIAL_MEDICO },
      },
    ]);
    batchRepo.find.mockResolvedValue([
      { id: 'b1', availableQuantity: 5, expirationDate: '2020-01-01' },
    ]);

    const kpis = await service.getKpiSummary();
    expect(kpis).toEqual({
      totalProducts: 2,
      totalVariants: 3,
      medicationCount: 1,
      materialCount: 1,
      lowStockCount: 1,
      outOfStockCount: 1,
      expiringSoonBatchesCount: 0,
      expiredBatchesCount: 1,
    });
  });

  it('debe excluir lotes vencidos en salidas normales (EXIT_DISPENSATION) y permitirlos en EXIT_EXPIRED', async () => {
    const expiredBatch = {
      id: 'b-expired',
      variantId: 'var-1',
      batchNumber: 'L-EXP',
      availableQuantity: 10,
      unitCost: 1.0,
      expirationDate: '2020-01-01',
      status: InventoryBatchStatus.ACTIVE,
      createdAt: new Date('2020-01-01T00:00:00Z'),
    };
    const validBatch = {
      id: 'b-valid',
      variantId: 'var-1',
      batchNumber: 'L-OK',
      availableQuantity: 5,
      unitCost: 1.2,
      expirationDate: '2029-12-31',
      status: InventoryBatchStatus.ACTIVE,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const variant = { id: 'var-1', sku: 'MED-01', currentStock: 15 };

    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      find: vi.fn().mockResolvedValue([expiredBatch, validBatch]),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => m),
      save: vi.fn(async (m) => m),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    await expect(
      service.registerStockExit({
        variantId: 'var-1',
        movementType: InventoryMovementType.EXIT_DISPENSATION,
        quantity: 8,
        reasonOrNotes: 'Dispensación paciente',
      }),
    ).rejects.toThrow(InvalidDomainOperationException);

    const expiredMovements = await service.registerStockExit({
      variantId: 'var-1',
      movementType: InventoryMovementType.EXIT_EXPIRED,
      quantity: 8,
      reasonOrNotes: 'Descarte por vencimiento',
    });

    expect(expiredMovements).toHaveLength(1);
    expect(expiredMovements[0].batchId).toBe('b-expired');
    expect(expiredBatch.availableQuantity).toBe(2);
    expect(variant.currentStock).toBe(7);
  });
});
