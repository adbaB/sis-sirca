import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { SystemCounter } from '../../common/entities/system-counter.entity';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import {
  Eventuality,
  EventualityStatus,
  EventualityType,
} from '../../eventualities/entities/eventuality.entity';
import {
  EventualityTreatmentItem,
  TreatmentApplicationMode,
} from '../../eventualities/entities/eventuality-treatment-item.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { User } from '../../users/entities/user.entity';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from '../entities/treatment-application-order-item.entity';
import { NursingOrdersCommandService } from './nursing-orders-command.service';
import { NursingOrdersQueryService } from './nursing-orders-query.service';

describe('NursingOrdersCommandService', () => {
  let service: NursingOrdersCommandService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockManager: { getRepository: ReturnType<typeof vi.fn> };
  let mockDataSource: Partial<DataSource>;
  let mockQueryService: Partial<NursingOrdersQueryService>;

  beforeEach(() => {
    repos = new Map();
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn().mockResolvedValue(null),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'generated-id', ...d })),
          save: vi.fn(async (d: Record<string, unknown>) => d),
          delete: vi.fn().mockResolvedValue({ affected: 0 }),
        });
      }
      return repos.get(entity)!;
    };

    mockManager = { getRepository: vi.fn(getRepo) };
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
    mockQueryService = {
      findOne: vi.fn(
        async (id: string) =>
          ({ id, orderNumber: 'ORD-TRT-2026-0001' }) as TreatmentApplicationOrder,
      ),
    };

    service = new NursingOrdersCommandService(
      mockDataSource as DataSource,
      mockQueryService as NursingOrdersQueryService,
    );
  });

  it('createManualOrder genera orden ORD-TRT-YYYY-NNNN en estado PENDING e items', async () => {
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
        personId: 'person-1',
        contractPersonId: 'cp-1',
        doctorId: 'doc-1',
      } as Eventuality),
    });
    repos.set(InventoryProductVariant, {
      find: vi.fn().mockResolvedValue([{ id: 'var-1', isActive: true }]),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({ id: 'user-1', doctorId: 'doc-1' }),
    });
    repos.set(SystemCounter, {
      findOne: vi.fn().mockResolvedValue({ key: 'NURSING_ORDER_2026', value: 1 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const savedOrders: Array<Record<string, unknown>> = [];
    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => ({ id: 'ord-1', ...d })),
      save: vi.fn(async (d) => {
        savedOrders.push(d);
        return d;
      }),
    });
    const savedItems: Array<Record<string, unknown>> = [];
    repos.set(TreatmentApplicationOrderItem, {
      create: vi.fn((d) => d),
      save: vi.fn(async (rows) => {
        savedItems.push(...rows);
        return rows;
      }),
    });

    const result = await service.createManualOrder(
      {
        eventualityId: 'evt-1',
        clinicalIndications: 'Vigilar reacción',
        items: [
          {
            inventoryVariantId: 'var-1',
            medicationName: 'Ceftriaxona 1g',
            dosage: '1g',
            administrationRoute: 'EV',
            quantityOrdered: 1,
          },
        ],
      },
      'user-1',
    );

    expect(savedOrders[0]).toMatchObject({
      eventualityId: 'evt-1',
      status: TreatmentApplicationOrderStatus.PENDING,
      orderedByDoctorId: 'doc-1',
      orderedByUserId: 'user-1',
    });
    expect(String(savedOrders[0].orderNumber)).toMatch(/^ORD-TRT-\d{4}-0001$/);
    expect(savedItems).toHaveLength(1);
    expect(result.id).toBe('ord-1');
  });

  it('createManualOrder rechaza eventualidad CLOSED o inexistente', async () => {
    repos.set(Eventuality, { findOne: vi.fn().mockResolvedValue(null) });
    await expect(
      service.createManualOrder(
        {
          eventualityId: 'missing-evt',
          items: [{ medicationName: 'Med', dosage: '1', quantityOrdered: 1 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(EntityNotFoundException);

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({ id: 'evt-closed', status: EventualityStatus.CLOSED }),
    });
    await expect(
      service.createManualOrder(
        {
          eventualityId: 'evt-closed',
          items: [{ medicationName: 'Med', dosage: '1', quantityOrdered: 1 }],
        },
        'user-1',
      ),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('startOrder y cancelOrder aplican transiciones válidas y rechazan órdenes ya aplicadas', async () => {
    const order = {
      id: 'ord-1',
      status: TreatmentApplicationOrderStatus.PENDING,
    } as TreatmentApplicationOrder;
    const orderSave = vi.fn(async (d) => d);
    repos.set(TreatmentApplicationOrder, {
      findOne: vi.fn().mockResolvedValue(order),
      save: orderSave,
    });

    await service.startOrder('ord-1', 'nurse-1');
    expect(order.status).toBe(TreatmentApplicationOrderStatus.IN_PROGRESS);
    expect(order.appliedByUserId).toBe('nurse-1');

    await service.cancelOrder('ord-1', { reason: 'Paciente rechazó aplicación' }, 'nurse-1');
    expect(order.status).toBe(TreatmentApplicationOrderStatus.CANCELLED);
    expect(order.cancellationReason).toBe('Paciente rechazó aplicación');

    await expect(service.startOrder('ord-1', 'nurse-1')).rejects.toThrow(
      InvalidDomainOperationException,
    );
  });

  it('syncOrderFromConsultation crea orden PENDING para ítems NURSING_ORDER y actualiza si sigue PENDING', async () => {
    const eventuality = {
      id: 'evt-aps-1',
      type: EventualityType.APS,
      personId: 'p-1',
      contractPersonId: 'cp-1',
    } as Eventuality;

    const treatmentItems = [
      {
        id: 'ti-amb',
        medicationName: 'Loratadina',
        dosage: '10mg',
        applicationMode: TreatmentApplicationMode.AMBULATORY_RECIPE,
      },
      {
        id: 'ti-nurs',
        inventoryVariantId: 'var-ket',
        medicationName: 'Ketorolaco 30mg',
        dosage: '30mg',
        administrationRoute: 'IM',
        applicationMode: TreatmentApplicationMode.NURSING_ORDER,
        quantityRequested: 1,
      },
    ] as EventualityTreatmentItem[];

    repos.set(TreatmentApplicationOrder, {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => ({ id: 'ord-sync-1', ...d })),
      save: vi.fn(async (d) => d),
    });
    const itemSave = vi.fn(async (rows) => rows);
    repos.set(TreatmentApplicationOrderItem, {
      create: vi.fn((d) => d),
      save: itemSave,
      delete: vi.fn(),
    });

    const created = await service.syncOrderFromConsultation(
      mockManager as unknown as DataSource['manager'],
      eventuality,
      treatmentItems,
      'Aplicar lento',
      'doc-1',
      'user-doc',
    );
    expect(created).not.toBeNull();
    expect(itemSave).toHaveBeenCalledWith([
      expect.objectContaining({
        treatmentItemId: 'ti-nurs',
        medicationName: 'Ketorolaco 30mg',
        quantityOrdered: 1,
      }),
    ]);

    // Ahora simula que la orden ya está PENDING y se actualizan ítems
    const pendingOrder = {
      id: 'ord-sync-1',
      status: TreatmentApplicationOrderStatus.PENDING,
    } as TreatmentApplicationOrder;
    const itemDelete = vi.fn().mockResolvedValue({ affected: 1 });
    repos.set(TreatmentApplicationOrder, {
      find: vi.fn().mockResolvedValue([pendingOrder]),
      save: vi.fn(async (d) => d),
    });
    repos.set(TreatmentApplicationOrderItem, {
      delete: itemDelete,
      create: vi.fn((d) => d),
      save: itemSave,
    });

    await service.syncOrderFromConsultation(
      mockManager as unknown as DataSource['manager'],
      eventuality,
      treatmentItems,
      'Nueva indicación',
      'doc-1',
      'user-doc',
    );
    expect(itemDelete).toHaveBeenCalledWith({ orderId: 'ord-sync-1' });
  });

  it('syncOrderFromConsultation NUNCA muta órdenes IN_PROGRESS o APPLIED', async () => {
    const eventuality = {
      id: 'evt-aps-2',
      personId: 'p-1',
      contractPersonId: 'cp-1',
    } as Eventuality;

    const orderSave = vi.fn(async (d) => d);
    const itemDelete = vi.fn();
    repos.set(TreatmentApplicationOrder, {
      find: vi
        .fn()
        .mockResolvedValue([
          { id: 'ord-in-prog', status: TreatmentApplicationOrderStatus.IN_PROGRESS },
        ]),
      save: orderSave,
    });
    repos.set(TreatmentApplicationOrderItem, { delete: itemDelete });

    const res = await service.syncOrderFromConsultation(
      mockManager as unknown as DataSource['manager'],
      eventuality,
      [
        {
          id: 'ti-1',
          medicationName: 'Omeprazol',
          dosage: '40mg',
          applicationMode: TreatmentApplicationMode.NURSING_ORDER,
          quantityRequested: 1,
        } as EventualityTreatmentItem,
      ],
      'Indicación',
      'doc-1',
      'user-doc',
    );

    expect(res).toBeNull();
    expect(orderSave).not.toHaveBeenCalled();
    expect(itemDelete).not.toHaveBeenCalled();
  });

  it('syncOrderFromConsultation crea una nueva orden PENDING solo para ítems nuevos cuando ya existe orden APPLIED', async () => {
    const eventuality = {
      id: 'evt-aps-ic',
      type: EventualityType.APS,
      personId: 'p-1',
      contractPersonId: 'cp-1',
    } as Eventuality;

    const orderSave = vi.fn(async (d) => d);
    repos.set(TreatmentApplicationOrder, {
      find: vi
        .fn()
        .mockResolvedValue([
          { id: 'ord-applied', status: TreatmentApplicationOrderStatus.APPLIED },
        ]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((d) => ({ id: 'ord-new-ic', ...d })),
      save: orderSave,
    });
    const itemSave = vi.fn(async (rows) => rows);
    repos.set(TreatmentApplicationOrderItem, {
      find: vi.fn().mockResolvedValue([{ treatmentItemId: 'ti-old' }]),
      create: vi.fn((d) => d),
      save: itemSave,
    });

    const res = await service.syncOrderFromConsultation(
      mockManager as unknown as DataSource['manager'],
      eventuality,
      [
        {
          id: 'ti-old',
          medicationName: 'Ketorolaco',
          dosage: '30mg',
          applicationMode: TreatmentApplicationMode.NURSING_ORDER,
          quantityRequested: 1,
        } as EventualityTreatmentItem,
        {
          id: 'ti-ic-new',
          inventoryVariantId: 'var-2',
          medicationName: 'Dexametasona 8mg',
          dosage: '8mg',
          administrationRoute: 'IM',
          applicationMode: TreatmentApplicationMode.NURSING_ORDER,
          quantityRequested: 1,
        } as EventualityTreatmentItem,
      ],
      'Aplicar en interconsulta',
      'doc-2',
      'user-doc-2',
    );

    expect(res).not.toBeNull();
    expect(itemSave).toHaveBeenCalledWith([
      expect.objectContaining({
        treatmentItemId: 'ti-ic-new',
        medicationName: 'Dexametasona 8mg',
      }),
    ]);
  });
});
