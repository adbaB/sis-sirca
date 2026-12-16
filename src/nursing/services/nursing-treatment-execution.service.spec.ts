import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Eventuality, EventualityStatus } from '../../eventualities/entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
} from '../../eventualities/entities/eventuality-extraction-detail.entity';
import {
  EventualityMovement,
  MovementCategory,
} from '../../eventualities/entities/eventuality-movement.entity';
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
import { TreatmentApplicationMaterial } from '../entities/treatment-application-material.entity';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from '../entities/treatment-application-order-item.entity';
import { NursingTreatmentExecutionService } from './nursing-treatment-execution.service';

describe('NursingTreatmentExecutionService', () => {
  let service: NursingTreatmentExecutionService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockQueryRunner: Record<string, ReturnType<typeof vi.fn> | boolean | unknown>;
  let mockInventoryStockService: Partial<InventoryStockService>;
  let mockCoveragePeriodService: Partial<CoveragePeriodService>;
  let mockSystemSettingsService: Partial<SystemSettingsService>;
  let mockStaffDispensationService: {
    resolveTargetIfInternalStaff: ReturnType<typeof vi.fn>;
    recordDispensation: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    repos = new Map();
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
      find: vi.fn().mockResolvedValue([
        {
          id: 'wh-enfermeria',
          code: 'ALM-ENFERMERIA',
          name: 'Almacén de Enfermería',
          isDefault: false,
          allowsDispatch: false,
          allowsTreatmentApplication: true,
          isActive: true,
        },
      ]),
    });
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn().mockResolvedValue(null),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'created-1', ...d })),
          save: vi.fn(async (d: Record<string, unknown>) => d),
        });
      }
      return repos.get(entity)!;
    };

    const mockManager = { getRepository: vi.fn(getRepo) };
    mockQueryRunner = {
      connect: vi.fn(),
      startTransaction: vi.fn(async () => {
        mockQueryRunner.isTransactionActive = true;
      }),
      commitTransaction: vi.fn(async () => {
        mockQueryRunner.isTransactionActive = false;
      }),
      rollbackTransaction: vi.fn(async () => {
        mockQueryRunner.isTransactionActive = false;
      }),
      release: vi.fn(),
      isTransactionActive: false,
      manager: mockManager,
    };

    const mockDataSource: Partial<DataSource> = {
      manager: mockManager as unknown as DataSource['manager'],
      createQueryRunner: vi.fn().mockReturnValue(mockQueryRunner),
    };

    mockInventoryStockService = {
      deductStockFefoWithinTransaction: vi.fn(),
    };
    mockCoveragePeriodService = {
      updateLockedCoverageWithCap: vi.fn().mockResolvedValue({
        period: { id: 'period-1' },
        actualLockedAmount: 30,
        excessAmount: 0,
      }),
      releaseAndDeductCoverage: vi.fn().mockResolvedValue({ id: 'period-1' }),
    };
    mockSystemSettingsService = {
      getNumeric: vi.fn().mockResolvedValue(2.0),
    };
    mockStaffDispensationService = {
      resolveTargetIfInternalStaff: vi.fn().mockResolvedValue(null),
      recordDispensation: vi.fn().mockResolvedValue({ id: 'disp-1' }),
    };

    service = new NursingTreatmentExecutionService(
      mockDataSource as DataSource,
      mockInventoryStockService as InventoryStockService,
      mockCoveragePeriodService as CoveragePeriodService,
      mockSystemSettingsService as SystemSettingsService,
      mockStaffDispensationService as unknown as StaffDispensationService,
    );
  });

  it('executeOrder descuenta medicamentos + materiales por FEFO, crea SIRCA_INVENTORY y carga cobertura con tope', async () => {
    const order = {
      id: 'ord-1',
      orderNumber: 'ORD-TRT-2026-0001',
      eventualityId: 'evt-1',
      status: TreatmentApplicationOrderStatus.IN_PROGRESS,
      totalInventoryCost: 0,
      totalCoverageCharged: 0,
    } as TreatmentApplicationOrder;

    const orderItems = [
      {
        id: 'oi-sirca',
        orderId: 'ord-1',
        inventoryVariantId: 'var-med',
        medicationName: 'Ceftriaxona 1g',
        quantityOrdered: 1,
      },
      {
        id: 'oi-ext',
        orderId: 'ord-1',
        inventoryVariantId: null,
        medicationName: 'Med Externo Paciente',
        quantityOrdered: 1,
      },
    ] as TreatmentApplicationOrderItem[];

    const eventuality = {
      id: 'evt-1',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'period-1',
      appliedFactor: 2.0,
      totalCost: 0,
      reservedCoverageAmount: 0,
      totalCoverageDeducted: 0,
    } as Eventuality;

    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue(order),
      save: vi.fn(async (d) => d),
    });
    repos.set(TreatmentApplicationOrderItem, {
      find: vi.fn().mockResolvedValue(orderItems),
      save: vi.fn(async (d) => d),
    });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(eventuality),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProductVariant, {
      findOne: vi.fn().mockResolvedValue({
        id: 'var-mat',
        productId: 'prod-mat',
        sku: 'JER-5CC',
        isActive: true,
        salePrice: null,
      }),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => {
        if (where.id === 'prod-med') {
          return {
            id: 'prod-med',
            name: 'Ceftriaxona',
            productType: InventoryProductType.MEDICAMENTO,
            isCoveredByPolicy: true,
            isActive: true,
          };
        }
        return {
          id: 'prod-mat',
          name: 'Jeringa 5cc',
          productType: InventoryProductType.MATERIAL_MEDICO,
          isCoveredByPolicy: true,
          isActive: true,
        };
      }),
    });

    const savedDetails: Array<Record<string, unknown>> = [];
    repos.set(EventualityExtractionDetail, {
      create: vi.fn((d) => ({ id: `eed-${savedDetails.length + 1}`, ...d })),
      save: vi.fn(async (d) => {
        savedDetails.push(d);
        return d;
      }),
    });
    const savedMaterials: Array<Record<string, unknown>> = [];
    repos.set(TreatmentApplicationMaterial, {
      create: vi.fn((d) => ({ id: 'tam-1', ...d })),
      save: vi.fn(async (d) => {
        savedMaterials.push(d);
        return d;
      }),
    });

    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!)
      .mockResolvedValueOnce({
        variant: {
          id: 'var-med',
          productId: 'prod-med',
          sku: 'CEF-1G',
          salePrice: 15,
        } as InventoryProductVariant,
        movements: [{ id: 'mov-med-1', quantity: 1, unitCost: 6 } as InventoryMovement],
        weightedUnitCost: 6,
        totalCost: 6,
      })
      .mockResolvedValueOnce({
        variant: {
          id: 'var-mat',
          productId: 'prod-mat',
          sku: 'JER-5CC',
          salePrice: null,
        } as InventoryProductVariant,
        movements: [{ id: 'mov-mat-1', quantity: 2, unitCost: 1.5 } as InventoryMovement],
        weightedUnitCost: 1.5,
        totalCost: 3,
      });

    vi.mocked(mockCoveragePeriodService.updateLockedCoverageWithCap!).mockResolvedValue({
      period: {} as never,
      actualLockedAmount: 21,
      excessAmount: 0,
    });

    const res = await service.executeOrder(
      'ord-1',
      {
        appliedItems: [
          { orderItemId: 'oi-sirca', isApplied: true, quantityApplied: 1 },
          { orderItemId: 'oi-ext', isApplied: true, quantityApplied: 1 },
        ],
        materials: [{ variantId: 'var-mat', quantityUsed: 2, notes: 'Vía permeable' }],
        vitalSigns: { ta: '115/75', fc: '78' },
        nursingNotes: 'Toleró tratamiento sin novedad.',
      },
      'nurse-1',
    );

    expect(mockInventoryStockService.deductStockFefoWithinTransaction).toHaveBeenCalledTimes(2);
    expect(mockInventoryStockService.deductStockFefoWithinTransaction).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        variantId: 'var-med',
        movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
      }),
    );
    expect(savedDetails).toHaveLength(2);
    expect(savedDetails[0]).toMatchObject({
      category: ConsumptionCategory.MEDICAMENTO,
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      totalCost: 6,
      calculatedSalePrice: 15,
    });
    expect(savedDetails[1]).toMatchObject({
      category: ConsumptionCategory.MATERIAL,
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      totalCost: 3,
      calculatedSalePrice: 6,
    });
    expect(savedMaterials).toHaveLength(1);
    expect(res.status).toBe(TreatmentApplicationOrderStatus.APPLIED);
    expect(res.totalInventoryCost).toBe(9);
    expect(res.totalCoverageCharged).toBe(21);
    expect(eventuality.totalCost).toBe(9);
    expect(eventuality.reservedCoverageAmount).toBe(21);
  });

  it('executeOrder en eventualidad CLOSED consolida en consumedCoverage y registra EventualityMovement', async () => {
    const order = {
      id: 'ord-closed',
      orderNumber: 'ORD-TRT-2026-0002',
      eventualityId: 'evt-closed',
      status: TreatmentApplicationOrderStatus.PENDING,
    } as TreatmentApplicationOrder;

    const eventuality = {
      id: 'evt-closed',
      status: EventualityStatus.CLOSED,
      coveragePeriodId: 'period-1',
      appliedFactor: 2.0,
      totalCost: 20,
      totalCoverageDeducted: 40,
    } as Eventuality;

    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue(order),
      save: vi.fn(async (d) => d),
    });
    repos.set(TreatmentApplicationOrderItem, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'oi-1',
          orderId: 'ord-closed',
          inventoryVariantId: 'var-1',
          medicationName: 'Ketorolaco',
          quantityOrdered: 1,
        },
      ]),
      save: vi.fn(async (d) => d),
    });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(eventuality),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({
        id: 'prod-1',
        name: 'Ketorolaco',
        isCoveredByPolicy: true,
        isActive: true,
      }),
    });
    const savedMovements: Array<Record<string, unknown>> = [];
    repos.set(EventualityMovement, {
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => {
        savedMovements.push(d);
        return d;
      }),
    });

    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!).mockResolvedValue({
      variant: {
        id: 'var-1',
        productId: 'prod-1',
        sku: 'KET-30',
        salePrice: null,
      } as InventoryProductVariant,
      movements: [{ id: 'mov-1', quantity: 1, unitCost: 4 } as InventoryMovement],
      weightedUnitCost: 4,
      totalCost: 4,
    });
    vi.mocked(mockCoveragePeriodService.updateLockedCoverageWithCap!).mockResolvedValue({
      period: {} as never,
      actualLockedAmount: 8,
      excessAmount: 0,
    });

    await service.executeOrder(
      'ord-closed',
      {
        appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 1 }],
        materials: [],
      },
      'nurse-1',
    );

    expect(mockCoveragePeriodService.releaseAndDeductCoverage).toHaveBeenCalledWith(
      'period-1',
      8,
      8,
      expect.anything(),
    );
    expect(eventuality.totalCoverageDeducted).toBe(48);
    expect(savedMovements).toHaveLength(1);
    expect(savedMovements[0]).toMatchObject({
      category: MovementCategory.MEDICAMENTO,
      costAmount: 4,
      coverageDeductedAmount: 8,
      consumesLimit: true,
    });
  });

  it('executeOrder hace rollback atómico cuando no hay stock suficiente en inventario', async () => {
    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue({
        id: 'ord-fail',
        orderNumber: 'ORD-TRT-2026-0003',
        eventualityId: 'evt-1',
        status: TreatmentApplicationOrderStatus.PENDING,
      }),
      save: vi.fn(),
    });
    repos.set(TreatmentApplicationOrderItem, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'oi-1',
          orderId: 'ord-fail',
          inventoryVariantId: 'var-empty',
          medicationName: 'Amikacina',
          quantityOrdered: 2,
        },
      ]),
    });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
        coveragePeriodId: 'period-1',
        appliedFactor: 2.0,
      }),
    });

    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!).mockRejectedValue(
      new InvalidDomainOperationException('Stock insuficiente en la variante "AMIK-500".'),
    );

    await expect(
      service.executeOrder(
        'ord-fail',
        {
          appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 2 }],
          materials: [],
        },
        'nurse-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);

    expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
    expect(mockCoveragePeriodService.updateLockedCoverageWithCap).not.toHaveBeenCalled();
  });

  it('executeOrder exige y registra staffDispensation cuando la eventualidad pertenece a personal interno SIRCA', async () => {
    const authorizerUuid = '11111111-2222-4333-8444-555555555555';
    const order = {
      id: 'ord-staff',
      orderNumber: 'ORD-TRT-2026-0099',
      eventualityId: 'evt-staff',
      status: TreatmentApplicationOrderStatus.PENDING,
    } as TreatmentApplicationOrder;
    const eventuality = {
      id: 'evt-staff',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'period-staff',
      appliedFactor: 2.0,
      totalCost: 0,
      reservedCoverageAmount: 0,
      totalCoverageDeducted: 0,
    } as Eventuality;

    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue(order),
      save: vi.fn(async (d) => d),
    });
    repos.set(TreatmentApplicationOrderItem, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'oi-1',
          orderId: 'ord-staff',
          inventoryVariantId: 'var-1',
          medicationName: 'Diclofenac',
          quantityOrdered: 1,
        },
      ]),
      save: vi.fn(async (d) => d),
    });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(eventuality),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProduct, {
      findOne: vi.fn().mockResolvedValue({
        id: 'prod-1',
        name: 'Diclofenac',
        isCoveredByPolicy: true,
        isActive: true,
      }),
    });

    mockStaffDispensationService.resolveTargetIfInternalStaff.mockResolvedValue({
      contractId: 'c-staff',
      contractPersonId: 'cp-staff',
      eventualityId: 'evt-staff',
    });

    await expect(
      service.executeOrder(
        'ord-staff',
        {
          appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 1 }],
          materials: [],
        },
        'nurse-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
    expect(mockInventoryStockService.deductStockFefoWithinTransaction).not.toHaveBeenCalled();

    vi.mocked(mockInventoryStockService.deductStockFefoWithinTransaction!).mockResolvedValue({
      variant: {
        id: 'var-1',
        productId: 'prod-1',
        sku: 'DIC-75',
        salePrice: null,
      } as InventoryProductVariant,
      movements: [{ id: 'mov-staff-1', quantity: 1, unitCost: 2 } as InventoryMovement],
      weightedUnitCost: 2,
      totalCost: 2,
    });

    const staffMeta = {
      clinicalReason: 'Lumbalgia aguda durante jornada',
      staffDepartment: 'Operaciones',
      staffRole: 'Analista',
      authorizerUserId: authorizerUuid,
    };

    const res = await service.executeOrder(
      'ord-staff',
      {
        appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 1 }],
        materials: [],
        staffDispensation: staffMeta,
      },
      'nurse-1',
    );

    expect(res.status).toBe(TreatmentApplicationOrderStatus.APPLIED);
    expect(res.warehouseId).toBe('wh-enfermeria');
    expect(mockStaffDispensationService.recordDispensation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        contractId: 'c-staff',
        contractPersonId: 'cp-staff',
        eventualityId: 'evt-staff',
        inventoryMovementId: 'mov-staff-1',
        metadata: staffMeta,
        createdByUserId: 'nurse-1',
      }),
    );
  });

  it('rechaza executeOrder si el almacén tiene allowsTreatmentApplication=false', async () => {
    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue({
        id: 'ord-1',
        orderNumber: 'ORD-1',
        eventualityId: 'evt-1',
        status: TreatmentApplicationOrderStatus.IN_PROGRESS,
      }),
    });
    repos.set(TreatmentApplicationOrderItem, {
      find: vi
        .fn()
        .mockResolvedValue([{ id: 'oi-1', medicationName: 'Diclofenac', quantityOrdered: 1 }]),
    });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
        appliedFactor: 2.0,
      }),
    });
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
    });

    await expect(
      service.executeOrder(
        'ord-1',
        {
          warehouseId: 'wh-principal',
          appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 1 }],
          materials: [],
        },
        'nurse-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });
});
