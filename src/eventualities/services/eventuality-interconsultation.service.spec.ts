import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource, IsNull } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { NursingOrdersCommandService } from '../../nursing/services/nursing-orders-command.service';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { User } from '../../users/entities/user.entity';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';
import { EventualityMedicalReport } from '../entities/eventuality-medical-report.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';
import {
  EventualityTreatmentItem,
  TreatmentApplicationMode,
} from '../entities/eventuality-treatment-item.entity';
import { EventualityInterconsultationService } from './eventuality-interconsultation.service';
import { EventualityQueueService } from './eventuality-queue.service';

describe('EventualityInterconsultationService', () => {
  let service: EventualityInterconsultationService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockQueueService: Partial<EventualityQueueService>;
  let mockNursingService: Partial<NursingOrdersCommandService>;
  let mockDataSource: Partial<DataSource>;

  beforeEach(() => {
    repos = new Map();
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn().mockResolvedValue(null),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'new-1', ...d })),
          save: vi.fn(async (d: Record<string, unknown>) => d),
          delete: vi.fn().mockResolvedValue({ affected: 0 }),
        });
      }
      return repos.get(entity)!;
    };

    const mockManager = { getRepository: vi.fn(getRepo) };
    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
      getRepository: mockManager.getRepository as unknown as DataSource['getRepository'],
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

    mockQueueService = { emitQueueUpdated: vi.fn() };
    mockNursingService = { syncOrderFromConsultation: vi.fn().mockResolvedValue(null) };

    service = new EventualityInterconsultationService(
      mockDataSource as DataSource,
      mockQueueService as EventualityQueueService,
      mockNursingService as NursingOrdersCommandService,
    );
  });

  it('startInterconsultation transitions PENDING -> IN_PROGRESS and enforces assigned doctor', async () => {
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'u-doc-2',
        doctorId: 'doc-2',
        doctor: { id: 'doc-2', isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:consultations' }] },
      }),
    });

    const ic = {
      id: 'ic-1',
      eventualityId: 'evt-1',
      assignedDoctorId: 'doc-2',
      status: InterconsultationStatus.PENDING,
      startedAt: null,
    } as EventualityInterconsultation;

    repos.set(EventualityInterconsultation, {
      findOne: vi.fn().mockResolvedValue(ic),
      save: vi.fn(async (d) => d),
    });

    const started = await service.startInterconsultation('ic-1', 'u-doc-2');
    expect(started.status).toBe(InterconsultationStatus.IN_PROGRESS);
    expect(started.startedAt).toBeInstanceOf(Date);

    repos.set(EventualityInterconsultation, {
      findOne: vi.fn().mockResolvedValue({ ...ic, assignedDoctorId: 'other-doc' }),
    });
    await expect(service.startInterconsultation('ic-1', 'u-doc-2')).rejects.toThrow(
      UnauthorizedDomainException,
    );
  });

  it('saveInterconsultation preserves initial doctor items/orders, closes APS to WAITING_INVOICE on discharge, and emits ATTENDED', async () => {
    const evt = {
      id: 'evt-aps-1',
      type: EventualityType.APS,
      status: EventualityStatus.CLINIC_PROCESS,
      queueNumber: 'A-002',
      personId: 'p-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      medicalServiceId: 'srv-aps',
    } as Eventuality;

    const ic = {
      id: 'ic-1',
      eventualityId: 'evt-aps-1',
      assignedDoctorId: 'doc-2',
      status: InterconsultationStatus.IN_PROGRESS,
      isDischargeReport: false,
      primaryCie10Code: null,
    } as EventualityInterconsultation;

    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'u-doc-2',
        doctorId: 'doc-2',
        doctor: { id: 'doc-2', firstName: 'Elena', lastName: 'Díaz', isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:consultations' }] },
      }),
    });
    repos.set(Doctor, {
      findOne: vi.fn().mockResolvedValue({
        id: 'doc-2',
        firstName: 'Elena',
        lastName: 'Díaz',
        specialty: 'Medicina Interna',
        mpps: 'MPPS-2',
        identityCard: '111',
      }),
    });
    const evtSave = vi.fn(async (d) => d);
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: evtSave,
    });
    repos.set(EventualityInterconsultation, {
      findOne: vi.fn().mockResolvedValue(ic),
      find: vi.fn().mockResolvedValue([{ id: 'ic-1', status: InterconsultationStatus.COMPLETED }]),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityMedicalReport, {
      findOne: vi.fn().mockResolvedValue({ id: 'mr-1', eventualityId: 'evt-aps-1' }),
      save: vi.fn(async (d) => d),
    });
    repos.set(InventoryProductVariant, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'var-med',
          isActive: true,
          concentration: '40mg',
          presentation: 'Ampolla',
          administrationRoute: 'EV',
          product: { name: 'Omeprazol', productType: InventoryProductType.MEDICAMENTO },
        },
      ]),
    });
    const trtDelete = vi.fn().mockResolvedValue({ affected: 1 });
    const trtSave = vi.fn(async (rows) => rows);
    repos.set(EventualityTreatmentItem, {
      delete: trtDelete,
      create: vi.fn((d) => d),
      save: trtSave,
      find: vi.fn().mockResolvedValue([]),
    });
    repos.set(MedicalService, {
      find: vi.fn().mockResolvedValue([{ id: 'srv-lab', name: 'Perfil Renal', isActive: true }]),
    });
    const srDelete = vi.fn().mockResolvedValue({ affected: 0 });
    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue([]),
      delete: srDelete,
      create: vi.fn((d) => d),
      save: vi.fn(async (rows) => rows),
    });

    await service.saveInterconsultation(
      'evt-aps-1',
      'ic-1',
      {
        primaryCie10Code: 'I10',
        dischargeDiagnosis: 'Hipertensión compensada',
        medicalReport: 'Paciente estable, egreso.',
        completeInterconsultation: true,
        treatmentItems: [
          {
            medicationName: 'Omeprazol 40mg',
            dosage: '40mg',
            frequency: 'Cada 24 horas',
            duration: 'Por 1 día',
            inventoryVariantId: 'var-med',
            applicationMode: TreatmentApplicationMode.NURSING_ORDER,
            quantityRequested: 1,
          },
        ],
        serviceRequests: [
          {
            requestType: ServiceRequestType.LABORATORY,
            medicalServiceId: 'srv-lab',
            serviceName: 'Perfil Renal',
          },
        ],
      },
      'u-doc-2',
    );

    expect(trtDelete).toHaveBeenCalledWith({
      eventualityId: 'evt-aps-1',
      interconsultationId: 'ic-1',
    });
    expect(srDelete).toHaveBeenCalledWith({
      eventualityId: 'evt-aps-1',
      interconsultationId: 'ic-1',
      status: ServiceRequestStatus.PENDING,
    });
    expect(srDelete).not.toHaveBeenCalledWith({
      eventualityId: 'evt-aps-1',
      interconsultationId: IsNull(),
      status: ServiceRequestStatus.PENDING,
    });
    expect(ic.status).toBe(InterconsultationStatus.COMPLETED);
    expect(ic.isDischargeReport).toBe(true);
    expect(evt.status).toBe(EventualityStatus.WAITING_INVOICE);
    expect(mockQueueService.emitQueueUpdated).toHaveBeenCalledWith({
      action: 'ATTENDED',
      eventualityId: 'evt-aps-1',
      queueNumber: 'A-002',
    });
  });

  it('rejects completing interconsultation without primaryCie10Code or when missing', async () => {
    repos.set(Eventuality, { findOne: vi.fn().mockResolvedValue(null) });
    await expect(service.saveInterconsultation('missing', 'ic-1', {}, 'u-1')).rejects.toThrow(
      EntityNotFoundException,
    );

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue({
        id: 'evt-1',
        status: EventualityStatus.CLINIC_PROCESS,
      }),
    });
    repos.set(EventualityInterconsultation, {
      findOne: vi.fn().mockResolvedValue({
        id: 'ic-1',
        eventualityId: 'evt-1',
        assignedDoctorId: 'doc-2',
        status: InterconsultationStatus.IN_PROGRESS,
        primaryCie10Code: null,
      }),
    });
    repos.set(User, {
      findOne: vi.fn().mockResolvedValue({
        id: 'u-2',
        doctorId: 'doc-2',
        doctor: { isMedicalAuditor: false },
        role: { permissions: [{ name: 'attend:consultations' }] },
      }),
    });

    await expect(
      service.saveInterconsultation('evt-1', 'ic-1', { completeInterconsultation: true }, 'u-2'),
    ).rejects.toThrow(InvalidDomainOperationException);
  });
});
