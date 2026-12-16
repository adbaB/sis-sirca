import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryStockService } from './inventory-stock.service';
import { StaffDispensationService } from './staff-dispensation.service';

const defaultWarehouse = {
  id: 'wh-principal',
  code: 'ALM-PRINCIPAL',
  name: 'Almacén Principal',
  isDefault: true,
  allowsDispatch: true,
  allowsTreatmentApplication: false,
  isActive: true,
};

function makeWarehouseTxRepo(warehouse = defaultWarehouse) {
  return {
    findOne: vi.fn().mockResolvedValue(warehouse),
    find: vi.fn().mockResolvedValue([warehouse]),
  };
}

describe('InventoryStockService', () => {
  let service: InventoryStockService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let variantRepo: { find: ReturnType<typeof vi.fn> };
  let batchRepo: { find: ReturnType<typeof vi.fn> };
  let movementRepo: { find: ReturnType<typeof vi.fn> };
  let mockStaffDispensationService: {
    resolveTargetIfInternalStaff: ReturnType<typeof vi.fn>;
    recordDispensation: ReturnType<typeof vi.fn>;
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

    variantRepo = { find: vi.fn() };
    batchRepo = { find: vi.fn() };
    movementRepo = { find: vi.fn() };
    mockStaffDispensationService = {
      resolveTargetIfInternalStaff: vi.fn().mockResolvedValue(null),
      recordDispensation: vi.fn().mockResolvedValue({ id: 'disp-1' }),
    };

    service = new InventoryStockService(
      mockDataSource as unknown as ConstructorParameters<typeof InventoryStockService>[0],
      variantRepo as unknown as ConstructorParameters<typeof InventoryStockService>[1],
      batchRepo as unknown as ConstructorParameters<typeof InventoryStockService>[2],
      movementRepo as unknown as ConstructorParameters<typeof InventoryStockService>[3],
      mockStaffDispensationService as unknown as StaffDispensationService,
    );
  });

  it('debe registrar entrada de lote con marca comercial, actualizar stock y generar movimiento Kardex', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-875', currentStock: 10, unitCost: 1.5 };
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      find: vi
        .fn()
        .mockResolvedValue([{ id: 'b-init', availableQuantity: 10, warehouseId: 'wh-principal' }]),
      create: vi.fn((b) => ({ id: 'batch-new', ...b })),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-1', ...m })),
      save: vi.fn(async (m) => m),
    };
    const warehouseTxRepo = makeWarehouseTxRepo();

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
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
      find: vi.fn().mockResolvedValue([]),
      create: vi.fn((b) => ({ id: 'batch-box', ...b })),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-box', ...m })),
      save: vi.fn(async (m) => m),
    };
    const warehouseTxRepo = makeWarehouseTxRepo();

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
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

    const scopedBatches = batches.map((b) => ({ ...b, warehouseId: 'wh-principal' }));
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      find: vi.fn().mockResolvedValue(scopedBatches),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => m),
      save: vi.fn(async (m) => m),
    };
    const warehouseTxRepo = makeWarehouseTxRepo();

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return warehouseTxRepo;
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
      where: {
        variantId: 'var-1',
        status: InventoryBatchStatus.ACTIVE,
        warehouseId: 'wh-principal',
      },
      lock: { mode: 'pessimistic_write' },
    });
    expect(scopedBatches[1].status).toBe(InventoryBatchStatus.DEPLETED);
    expect(scopedBatches[1].availableQuantity).toBe(0);
    expect(scopedBatches[0].availableQuantity).toBe(7);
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
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
      if (entity.name === 'InventoryProductVariant') {
        return { findOne: vi.fn().mockResolvedValue(variant) };
      }
      return { findOne: vi.fn().mockResolvedValue({ ...batch, warehouseId: 'wh-principal' }) };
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

  it('debe trasladar lote ACTIVE a QUARANTINE descontando stock usable y luego liberarlo a ACTIVE', async () => {
    const variant = { id: 'var-1', sku: 'AMOX-500', currentStock: 20 };
    const batch = {
      id: 'b-1',
      variantId: 'var-1',
      warehouseId: 'wh-principal',
      batchNumber: 'L-01',
      availableQuantity: 8,
      unitCost: 1.5,
      expirationDate: '2029-01-01',
      status: InventoryBatchStatus.ACTIVE,
    };

    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = {
      find: vi
        .fn()
        .mockImplementation(async () =>
          batch.status === InventoryBatchStatus.ACTIVE ? [batch] : [],
        ),
      findOne: vi.fn().mockResolvedValue(batch),
      save: vi.fn(async (b) => b),
    };
    const movementTxRepo = {
      create: vi.fn((m) => m),
      save: vi.fn(async (m) => m),
    };

    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    await service.updateBatchStatus(
      'b-1',
      { status: InventoryBatchStatus.QUARANTINE, reason: 'Inspección de empaque' },
      'user-1',
    );
    expect(batch.status).toBe(InventoryBatchStatus.QUARANTINE);
    expect(batch.availableQuantity).toBe(8);
    expect(variant.currentStock).toBe(12);
    expect(movementTxRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        warehouseId: 'wh-principal',
        movementType: InventoryMovementType.QUARANTINE_IN,
        quantity: 8,
        stockBefore: 8,
        stockAfter: 0,
      }),
    );

    await service.updateBatchStatus(
      'b-1',
      { status: InventoryBatchStatus.ACTIVE, reason: 'Aprobado por calidad' },
      'user-1',
    );
    expect(batch.status).toBe(InventoryBatchStatus.ACTIVE);
    expect(variant.currentStock).toBe(20);
    expect(movementTxRepo.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        warehouseId: 'wh-principal',
        movementType: InventoryMovementType.QUARANTINE_OUT,
        quantity: 8,
        stockBefore: 0,
        stockAfter: 8,
      }),
    );
  });

  it('debe calcular weightedUnitCost y totalCost en deductStockFefoWithinTransaction', async () => {
    const variant = { id: 'var-1', sku: 'MED-02', currentStock: 10 };
    const batches = [
      {
        id: 'b-1',
        variantId: 'var-1',
        batchNumber: 'L-1',
        availableQuantity: 4,
        unitCost: 2.0,
        expirationDate: '2028-01-01',
        status: InventoryBatchStatus.ACTIVE,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        id: 'b-2',
        variantId: 'var-1',
        batchNumber: 'L-2',
        availableQuantity: 6,
        unitCost: 3.0,
        expirationDate: '2028-06-01',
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
      create: vi.fn((m) => ({ id: `mov-${m.batchId}`, ...m })),
      save: vi.fn(async (m) => m),
    };
    const externalEm = {
      getRepository: vi.fn((entity: { name?: string }) => {
        if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
        if (entity.name === 'InventoryProductVariant') return variantTxRepo;
        if (entity.name === 'InventoryBatch') return batchTxRepo;
        return movementTxRepo;
      }),
    };

    const result = await service.deductStockFefoWithinTransaction(
      externalEm as unknown as Parameters<typeof service.deductStockFefoWithinTransaction>[0],
      {
        variantId: 'var-1',
        quantity: 6,
        movementType: InventoryMovementType.EXIT_EVENTUALITY,
        reasonOrNotes: 'Despacho eventualidad',
        eventualityId: 'ev-1',
        userId: 'user-1',
      },
    );

    expect(result.movements).toHaveLength(2);
    expect(result.totalCost).toBe(14);
    expect(result.weightedUnitCost).toBe(2.33);
    expect(variant.currentStock).toBe(4);
  });

  it('debe excluir lotes vencidos en salidas normales (EXIT_DISPENSATION) y permitirlos en EXIT_EXPIRED', async () => {
    const expiredBatch = {
      id: 'b-expired',
      variantId: 'var-1',
      warehouseId: 'wh-principal',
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
      warehouseId: 'wh-principal',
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
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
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

  it('debe exigir y registrar staffDispensation al egresar EXIT_DISPENSATION para personal interno SIRCA', async () => {
    const authorizerUuid = '11111111-2222-4333-8444-555555555555';
    mockStaffDispensationService.resolveTargetIfInternalStaff.mockResolvedValue({
      contractId: 'c-staff',
      contractPersonId: 'cp-staff',
      eventualityId: null,
    });
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
      return {};
    });

    await expect(
      service.registerStockExit(
        {
          variantId: 'var-1',
          movementType: InventoryMovementType.EXIT_DISPENSATION,
          quantity: 1,
          contractPersonId: 'cp-staff',
          reasonOrNotes: 'Entrega directa personal',
        },
        'user-op',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);

    const variant = { id: 'var-1', sku: 'ACET-500', currentStock: 5 };
    const batch = {
      id: 'b-1',
      variantId: 'var-1',
      warehouseId: 'wh-principal',
      batchNumber: 'L-1',
      availableQuantity: 5,
      unitCost: 1.0,
      expirationDate: '2029-12-31',
      status: InventoryBatchStatus.ACTIVE,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const variantTxRepo = {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (v) => v),
    };
    const batchTxRepo = { find: vi.fn().mockResolvedValue([batch]), save: vi.fn(async (b) => b) };
    const movementTxRepo = {
      create: vi.fn((m) => ({ id: 'mov-staff-1', ...m })),
      save: vi.fn(async (m) => m),
    };
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo();
      if (entity.name === 'InventoryProductVariant') return variantTxRepo;
      if (entity.name === 'InventoryBatch') return batchTxRepo;
      return movementTxRepo;
    });

    const movements = await service.registerStockExit(
      {
        variantId: 'var-1',
        movementType: InventoryMovementType.EXIT_DISPENSATION,
        quantity: 1,
        contractPersonId: 'cp-staff',
        reasonOrNotes: 'Entrega directa personal',
        staffDispensation: {
          clinicalReason: 'Cefalea en turno operativo',
          staffDepartment: 'Operaciones',
          staffRole: 'Analista',
          authorizerUserId: authorizerUuid,
        },
      },
      'user-op',
    );

    expect(movements).toHaveLength(1);
    expect(mockStaffDispensationService.recordDispensation).toHaveBeenCalledWith(
      mockEm,
      expect.objectContaining({
        contractId: 'c-staff',
        contractPersonId: 'cp-staff',
        inventoryMovementId: 'mov-staff-1',
        createdByUserId: 'user-op',
      }),
    );
  });

  it('rechaza EXIT_DISPENSATION si el almacén seleccionado tiene allowsDispatch=false', async () => {
    const nonDispatchWarehouse = {
      ...defaultWarehouse,
      id: 'wh-enfermeria',
      code: 'ALM-ENFERMERIA',
      name: 'Almacén de Enfermería',
      isDefault: false,
      allowsDispatch: false,
      allowsTreatmentApplication: true,
    };
    mockEm.getRepository.mockImplementation((entity: { name?: string }) => {
      if (entity.name === 'InventoryWarehouse') return makeWarehouseTxRepo(nonDispatchWarehouse);
      return {};
    });

    await expect(
      service.registerStockExit(
        {
          variantId: 'var-1',
          warehouseId: 'wh-enfermeria',
          movementType: InventoryMovementType.EXIT_DISPENSATION,
          quantity: 1,
          reasonOrNotes: 'Intento desde enfermería',
        },
        'user-op',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });
});
