import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import {
  InventoryBatch,
  InventoryBatchStatus,
} from '../../inventory/entities/inventory-batch.entity';
import {
  InventoryMovement,
  InventoryMovementType,
} from '../../inventory/entities/inventory-movement.entity';
import {
  InventoryProduct,
  InventoryProductType,
} from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { InventoryWarehouse } from '../../inventory/entities/inventory-warehouse.entity';
import { InventoryStockService } from '../../inventory/services/inventory-stock.service';
import { StaffDispensationService } from '../../inventory/services/staff-dispensation.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityInventoryService } from './eventuality-inventory.service';

describe('EventualityInventoryService', () => {
  let service: EventualityInventoryService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockDataSource: Partial<DataSource>;
  let mockInventoryStockService: Partial<InventoryStockService>;
  let mockCoveragePeriodService: Partial<CoveragePeriodService>;
  let mockSystemSettingsService: Partial<SystemSettingsService>;

  beforeEach(() => {
    repos = new Map();
    repos.set(InventoryWarehouse, {
      findOne: vi.fn().mockResolvedValue({
        id: 'wh-principal',
        code: 'ALM-PRINCIPAL',
        name: 'Almacén Principal',
        isDefault: true,
        allowsDispatch: true,
        allowsTreatmentApplication: false,
        isActive: true,
      }),
      find: vi.fn().mockResolvedValue([
        {
          id: 'wh-principal',
          code: 'ALM-PRINCIPAL',
          name: 'Almacén Principal',
          isDefault: true,
          allowsDispatch: true,
          allowsTreatmentApplication: false,
          isActive: true,
        },
      ]),
    });
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn(),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'created-1', ...d })),
          save: vi.fn(async (d: Record<string, unknown>) => d),
        });
      }
      return repos.get(entity)!;
    };

    const mockManager = { getRepository: vi.fn(getRepo) };
    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        isTransactionActive: false,
        manager: mockManager,
      }),
    };

    mockInventoryStockService = {
      deductStockFefoWithinTransaction: vi.fn(),
    };
    mockCoveragePeriodService = {
      updateLockedCoverageWithCap: vi.fn().mockResolvedValue({
        period: { id: 'period-1' },
        actualLockedAmount: 24,
        excessAmount: 0,
      }),
    };
    mockSystemSettingsService = {
      getNumeric: vi.fn().mockResolvedValue(2.0),
    };

    service = new EventualityInventoryService(
      mockDataSource as DataSource,
      mockInventoryStockService as InventoryStockService,
      mockCoveragePeriodService as CoveragePeriodService,
      mockSystemSettingsService as SystemSettingsService,
    );
  });

  it('dispatchFromInventory descuenta por FEFO, crea detalles SIRCA_INVENTORY y reserva cobertura con tope', async () => {
    const evt = {
      id: 'evt-1',
      claimNumber: '2026000501',
      type: EventualityType.EMERGENCY,
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'period-1',
      appliedFactor: 2.0,
      totalCost: 10,
      reservedCoverageAmount: 20,
      totalCoverageDeducted: 20,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({
        id: 'prod-1',
        name: 'Amoxicilina',
        productType: InventoryProductType.MEDICAMENTO,
        isCoveredByPolicy: true,
      }),
    });
    const savedDetails: Array<Record<string, unknown>> = [];
    repos.set(EventualityExtractionDetail, {
      create: vi.fn((d) => ({ id: 'eed-sirca-1', ...d })),
      save: vi.fn(async (d) => {
        savedDetails.push(d);
        return d;
      }),
    });

    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!).mockResolvedValue({
      variant: {
        id: 'var-1',
        productId: 'prod-1',
        sku: 'AMOX-500',
        concentration: '500mg',
        presentation: 'Cápsula',
        salePrice: null,
      } as InventoryProductVariant,
      movements: [
        {
          id: 'mov-exit-1',
          quantity: 2,
          unitCost: 5,
        } as InventoryMovement,
      ],
      weightedUnitCost: 5,
      totalCost: 10,
    });

    vi.mocked(mockCoveragePeriodService.updateLockedCoverageWithCap!).mockResolvedValue({
      period: {} as never,
      actualLockedAmount: 40,
      excessAmount: 0,
    });

    const result = await service.dispatchFromInventory(
      'evt-1',
      { items: [{ variantId: 'var-1', quantity: 2 }] },
      'user-1',
    );

    expect(mockInventoryStockService.deductStockFefoWithinTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        variantId: 'var-1',
        quantity: 2,
        movementType: InventoryMovementType.EXIT_EVENTUALITY,
        eventualityId: 'evt-1',
        userId: 'user-1',
      }),
    );
    expect(savedDetails).toHaveLength(1);
    expect(savedDetails[0]).toMatchObject({
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      category: ConsumptionCategory.MEDICAMENTO,
      itemName: 'Amoxicilina 500mg Cápsula',
      quantity: 2,
      unitCost: 5,
      totalCost: 10,
      calculatedSalePrice: 20,
      inventoryVariantId: 'var-1',
      inventoryMovementId: 'mov-exit-1',
      returnedQuantity: 0,
    });
    expect(result.coverageAdded).toBe(20);
    expect(result.patientExcessAdded).toBe(0);
    expect(result.eventuality.totalCost).toBe(20);
    expect(result.eventuality.reservedCoverageAmount).toBe(40);
  });

  it('dispatchFromInventory rechaza eventualidad CLOSED con InvalidDomainOperationException', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-closed',
        status: EventualityStatus.CLOSED,
      }),
    });

    await expect(
      service.dispatchFromInventory('evt-closed', {
        items: [{ variantId: 'var-1', quantity: 1 }],
      }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('returnToInventory reintegra parcialmente lote DEPLETED->ACTIVE, crea ENTRY_RETURN y libera cobertura', async () => {
    const evt = {
      id: 'evt-1',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'period-1',
      totalCost: 50,
      reservedCoverageAmount: 100,
      totalCoverageDeducted: 100,
    } as Eventuality;
    const detail = {
      id: 'eed-1',
      eventualityId: 'evt-1',
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      status: ExtractionStatus.ADDED,
      quantity: 10,
      returnedQuantity: 0,
      unitCost: 5,
      totalCost: 50,
      calculatedSalePrice: 100,
      inventoryVariantId: 'var-1',
      inventoryMovementId: 'mov-out-1',
    } as EventualityExtractionDetail;

    const batch = {
      id: 'batch-1',
      variantId: 'var-1',
      availableQuantity: 0,
      status: InventoryBatchStatus.DEPLETED,
    } as InventoryBatch;
    const variant = {
      id: 'var-1',
      productId: 'prod-1',
      currentStock: 0,
    } as InventoryProductVariant;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityExtractionDetail, {
      findOne: vi.fn().mockResolvedValue(detail),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryMovement, {
      findOne: vi.fn().mockResolvedValue({ id: 'mov-out-1', batchId: 'batch-1', unitCost: 5 }),
      create: vi.fn((d) => ({ id: 'mov-return-1', ...d })),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProductVariant, {
      findOne: vi.fn().mockResolvedValue(variant),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({ id: 'prod-1', isCoveredByPolicy: true }),
    });
    repos.set(InventoryBatch, {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue({ ...batch, warehouseId: 'wh-principal' }),
      save: vi.fn(async (d) => {
        Object.assign(batch, d);
        return batch;
      }),
    });

    vi.mocked(mockCoveragePeriodService.updateLockedCoverageWithCap!).mockResolvedValue({
      period: {} as never,
      actualLockedAmount: 60,
      excessAmount: 0,
    });

    const result = await service.returnToInventory(
      'evt-1',
      'eed-1',
      { quantity: 4, reason: 'No utilizado en sala' },
      'user-1',
    );

    expect(batch.availableQuantity).toBe(4);
    expect(batch.status).toBe(InventoryBatchStatus.ACTIVE);
    expect(variant.currentStock).toBe(4);
    expect(result.returnMovementId).toBe('mov-return-1');
    expect(result.updatedDetail.returnedQuantity).toBe(4);
    expect(result.updatedDetail.totalCost).toBe(30);
    expect(result.updatedDetail.calculatedSalePrice).toBe(60);
    expect(result.updatedDetail.status).toBe(ExtractionStatus.ADDED);
    expect(result.eventuality.totalCost).toBe(30);
    expect(result.eventuality.reservedCoverageAmount).toBe(60);
  });

  it('returnToInventory marca REMOVED en devolución total y rechaza filas no SIRCA_INVENTORY', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
        coveragePeriodId: 'period-1',
        totalCost: 20,
        reservedCoverageAmount: 40,
      }),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityExtractionDetail, {
      findOne: vi.fn().mockResolvedValue({
        id: 'eed-ocr',
        sourceType: ExtractionSourceType.OCR,
      }),
    });

    await expect(
      service.returnToInventory('evt-1', 'eed-ocr', { quantity: 1, reason: 'Error' }),
    ).rejects.toThrow(InvalidDomainOperationException);

    // Ahora probamos devolución total
    const detail = {
      id: 'eed-2',
      eventualityId: 'evt-1',
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      status: ExtractionStatus.ADDED,
      quantity: 2,
      returnedQuantity: 0,
      unitCost: 10,
      totalCost: 20,
      calculatedSalePrice: 40,
      inventoryVariantId: 'var-1',
      inventoryMovementId: 'mov-out-2',
    } as EventualityExtractionDetail;
    repos.set(EventualityExtractionDetail, {
      findOne: vi.fn().mockResolvedValue(detail),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryMovement, {
      findOne: vi.fn().mockResolvedValue({ id: 'mov-out-2', batchId: 'batch-1', unitCost: 10 }),
      create: vi.fn((d) => ({ id: 'mov-ret-2', ...d })),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProductVariant, {
      findOne: vi.fn().mockResolvedValue({ id: 'var-1', productId: 'prod-1', currentStock: 5 }),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({ id: 'prod-1', isCoveredByPolicy: true }),
    });
    repos.set(InventoryBatch, {
      find: vi
        .fn()
        .mockResolvedValue([{ id: 'batch-1', availableQuantity: 5, warehouseId: 'wh-principal' }]),
      findOne: vi.fn().mockResolvedValue({
        id: 'batch-1',
        warehouseId: 'wh-principal',
        availableQuantity: 5,
        status: InventoryBatchStatus.ACTIVE,
      }),
      save: vi.fn(async (d) => d),
    });
    vi.mocked(mockCoveragePeriodService.updateLockedCoverageWithCap!).mockResolvedValue({
      period: {} as never,
      actualLockedAmount: 0,
      excessAmount: 0,
    });

    const fullRes = await service.returnToInventory('evt-1', 'eed-2', {
      quantity: 2,
      reason: 'Devolución completa',
    });
    expect(fullRes.updatedDetail.status).toBe(ExtractionStatus.REMOVED);
    expect(fullRes.updatedDetail.returnedQuantity).toBe(2);
    expect(fullRes.eventuality.totalCost).toBe(0);
    expect(fullRes.eventuality.reservedCoverageAmount).toBe(0);
  });

  it('lanza EntityNotFoundException si la eventualidad no existe', async () => {
    repos.set(Eventuality, { findOne: vi.fn().mockResolvedValue(null) });
    await expect(
      service.dispatchFromInventory('missing', { items: [{ variantId: 'v', quantity: 1 }] }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('dispatchFromInventory exige staffDispensation cuando el contrato es isInternalStaff=true', async () => {
    const mockStaffDispensationService = {
      resolveTargetIfInternalStaff: vi.fn().mockResolvedValue({
        contractId: 'ctr-staff-1',
        contractPersonId: 'cp-staff-1',
        eventualityId: 'evt-staff-1',
      }),
      recordDispensation: vi.fn(),
    };
    const staffSvc = new EventualityInventoryService(
      mockDataSource as DataSource,
      mockInventoryStockService as InventoryStockService,
      mockCoveragePeriodService as CoveragePeriodService,
      mockSystemSettingsService as SystemSettingsService,
      mockStaffDispensationService as unknown as StaffDispensationService,
    );
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-staff-1',
        status: EventualityStatus.CLINIC_PROCESS,
        coveragePeriodId: 'period-1',
      }),
    });

    await expect(
      staffSvc.dispatchFromInventory(
        'evt-staff-1',
        { items: [{ variantId: 'var-1', quantity: 1 }] },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
    expect(mockInventoryStockService.deductStockFefoWithinTransaction).not.toHaveBeenCalled();
    expect(mockStaffDispensationService.recordDispensation).not.toHaveBeenCalled();
  });

  it('dispatchFromInventory registra StaffDispensationRecord atómicamente para personal interno SIRCA', async () => {
    const mockStaffDispensationService = {
      resolveTargetIfInternalStaff: vi.fn().mockResolvedValue({
        contractId: 'ctr-staff-1',
        contractPersonId: 'cp-staff-1',
        eventualityId: 'evt-staff-1',
      }),
      recordDispensation: vi.fn().mockResolvedValue({ id: 'disp-1' }),
    };
    const staffSvc = new EventualityInventoryService(
      mockDataSource as DataSource,
      mockInventoryStockService as InventoryStockService,
      mockCoveragePeriodService as CoveragePeriodService,
      mockSystemSettingsService as SystemSettingsService,
      mockStaffDispensationService as unknown as StaffDispensationService,
    );
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-staff-1',
        claimNumber: '2026000800',
        status: EventualityStatus.CLINIC_PROCESS,
        coveragePeriodId: 'period-1',
        appliedFactor: 2.0,
        totalCost: 0,
        reservedCoverageAmount: 0,
        totalCoverageDeducted: 0,
      }),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({
        id: 'prod-1',
        name: 'Acetaminofén',
        productType: InventoryProductType.MEDICAMENTO,
        isCoveredByPolicy: true,
      }),
    });
    repos.set(EventualityExtractionDetail, {
      create: vi.fn((d) => ({ id: 'eed-staff-1', ...d })),
      save: vi.fn(async (d) => d),
    });
    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!).mockResolvedValue({
      variant: {
        id: 'var-1',
        productId: 'prod-1',
        sku: 'ACET-500',
        concentration: '500mg',
        presentation: 'Tableta',
        salePrice: null,
      } as InventoryProductVariant,
      movements: [{ id: 'mov-staff-1', quantity: 1, unitCost: 3 } as InventoryMovement],
      weightedUnitCost: 3,
      totalCost: 3,
    });

    const metadata = {
      clinicalReason: 'Dolor agudo post consulta APS',
      staffDepartment: 'Operaciones',
      staffRole: 'Analista',
      authorizerUserId: '11111111-1111-4111-8111-111111111111',
    };

    await staffSvc.dispatchFromInventory(
      'evt-staff-1',
      { items: [{ variantId: 'var-1', quantity: 1 }], staffDispensation: metadata },
      'user-1',
    );

    expect(mockStaffDispensationService.recordDispensation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        contractId: 'ctr-staff-1',
        contractPersonId: 'cp-staff-1',
        eventualityId: 'evt-staff-1',
        inventoryMovementId: 'mov-staff-1',
        metadata,
        createdByUserId: 'user-1',
      }),
    );
  });

  it('rechaza dispatchFromInventory si el almacén seleccionado tiene allowsDispatch=false', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
      }),
    });
    repos.set(InventoryWarehouse, {
      findOne: vi.fn().mockResolvedValue({
        id: 'wh-enfermeria',
        code: 'ALM-ENFERMERIA',
        name: 'Almacén de Enfermería',
        isDefault: false,
        allowsDispatch: false,
        allowsTreatmentApplication: true,
        isActive: true,
      }),
    });

    await expect(
      service.dispatchFromInventory(
        'evt-1',
        { warehouseId: 'wh-enfermeria', items: [{ variantId: 'var-1', quantity: 1 }] },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });
});
