import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { EventualityHospitalizationService } from './eventuality-hospitalization.service';

describe('EventualityHospitalizationService', () => {
  let service: EventualityHospitalizationService;
  let mockEm: { getRepository: ReturnType<typeof vi.fn> };
  let mockDataSource: { manager: typeof mockEm; createQueryRunner: ReturnType<typeof vi.fn> };
  let mockCoveragePeriodService: { getOrCreateActivePeriod: ReturnType<typeof vi.fn> };
  let mockSystemSettingsService: {
    getNumeric: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };
  let mockMetaWhatsappService: {
    sendMessage: ReturnType<typeof vi.fn>;
    sendTemplateMessage: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockEm = {
      getRepository: vi.fn(),
    };

    const mockQr = {
      manager: mockEm,
      connect: vi.fn().mockResolvedValue(undefined),
      startTransaction: vi.fn().mockResolvedValue(undefined),
      commitTransaction: vi.fn().mockResolvedValue(undefined),
      rollbackTransaction: vi.fn().mockResolvedValue(undefined),
      release: vi.fn().mockResolvedValue(undefined),
      isTransactionActive: false,
    };

    mockDataSource = {
      manager: mockEm,
      createQueryRunner: vi.fn().mockReturnValue(mockQr),
    };

    mockCoveragePeriodService = {
      getOrCreateActivePeriod: vi.fn().mockResolvedValue({
        id: 'period-uuid-1',
        remainingCoverage: '1000.00',
        initialCoverage: '1000.00',
      }),
    };

    mockSystemSettingsService = {
      getNumeric: vi.fn().mockResolvedValue(2.0),
      get: vi.fn().mockImplementation((key: string, def?: string) => {
        if (key === 'EVENTUALITY_ALERT_PHONES') return Promise.resolve('584120000000');
        return Promise.resolve(def ?? 'alerta_cobertura_paciente');
      }),
    };

    mockMetaWhatsappService = {
      sendMessage: vi.fn().mockResolvedValue(undefined),
      sendTemplateMessage: vi.fn().mockResolvedValue(undefined),
    };

    service = new EventualityHospitalizationService(
      mockDataSource as unknown as ConstructorParameters<
        typeof EventualityHospitalizationService
      >[0],
      mockCoveragePeriodService as unknown as ConstructorParameters<
        typeof EventualityHospitalizationService
      >[1],
      mockSystemSettingsService as unknown as ConstructorParameters<
        typeof EventualityHospitalizationService
      >[2],
      mockMetaWhatsappService as unknown as ConstructorParameters<
        typeof EventualityHospitalizationService
      >[3],
    );
  });

  it('debe crear una hospitalización en PENDING_APPROVAL, sin claimNumber, con reserva 0 y botones WhatsApp', async () => {
    const mockContractPerson = {
      id: 'cp-uuid-1',
      person: { id: 'person-uuid-1', name: 'Juan Perez' },
      contract: {
        id: 'contract-uuid-1',
        status: ContractStatus.ACTIVE,
        startDate: new Date('2026-01-01'),
        expirationDate: new Date('2026-12-31'),
      },
      plan: { id: 'plan-1', name: 'Plan Platino', profitFactor: '2.50' },
    };

    const mockSavedEventuality = {
      id: 'evt-uuid-1',
      claimNumber: null,
      type: EventualityType.HOSPITALIZATION,
      status: EventualityStatus.PENDING_APPROVAL,
      requiresApproval: true,
      personId: 'person-uuid-1',
      contractPersonId: 'cp-uuid-1',
      coveragePeriodId: 'period-uuid-1',
      appliedFactor: 2.5,
      reservedCoverageAmount: 0.0,
      totalCost: 0.0,
      totalCoverageDeducted: 0.0,
      clinicName: 'Clínica San José',
    };

    mockEm.getRepository.mockImplementation((entity: unknown) => {
      if (entity === ContractPerson)
        return { findOne: vi.fn().mockResolvedValue(mockContractPerson) };
      if (entity === ContractPersonExclusion) return { find: vi.fn().mockResolvedValue([]) };
      return {
        create: vi.fn().mockReturnValue(mockSavedEventuality),
        save: vi.fn().mockResolvedValue(mockSavedEventuality),
      };
    });

    const result = await service.requestHospitalization({
      personId: 'person-uuid-1',
      contractPersonId: 'cp-uuid-1',
      clinicName: 'Clínica San José',
      admissionReason: 'Cirugía de urgencia',
    });

    expect(result.status).toBe(EventualityStatus.PENDING_APPROVAL);
    expect(result.type).toBe(EventualityType.HOSPITALIZATION);
    expect(result.requiresApproval).toBe(true);
    expect(result.claimNumber).toBeNull();
    expect(result.reservedCoverageAmount).toBe(0.0);
    expect(result.eligibilityWarnings).toEqual([]);
    expect(mockMetaWhatsappService.sendTemplateMessage).toHaveBeenCalledWith(
      '584120000000',
      expect.any(String),
      expect.objectContaining({
        paciente: 'Juan Perez',
        clinica: 'Clínica San José',
        razon_ingreso: 'Cirugía de urgencia',
      }),
      undefined,
      undefined,
      ['APPROVE_evt-uuid-1', 'REJECT_evt-uuid-1'],
    );
  });

  it('retorna eligibilityWarnings no bloqueantes cuando existen exclusiones o carencia de reactivación', async () => {
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const mockContractPerson = {
      id: 'cp-uuid-1',
      affiliationDate: new Date('2025-01-01'),
      person: { id: 'person-uuid-1', name: 'Juan Perez' },
      contract: {
        id: 'contract-uuid-1',
        status: ContractStatus.ACTIVE,
        reactivationEligibleAt: futureDate,
      },
      plan: { id: 'plan-1', name: 'Plan Oro', profitFactor: '2.00' },
    };

    mockEm.getRepository.mockImplementation((entity: unknown) => {
      if (entity === ContractPerson)
        return { findOne: vi.fn().mockResolvedValue(mockContractPerson) };
      if (entity === ContractPersonExclusion) {
        return {
          find: vi
            .fn()
            .mockResolvedValue([{ medicalServiceId: 'srv-hosp', reason: 'Preexistencia' }]),
        };
      }
      if (entity === MedicalService) {
        return {
          findOne: vi
            .fn()
            .mockResolvedValue({ id: 'srv-hosp', name: 'Hospitalización', categoryId: 'cat-1' }),
        };
      }
      if (entity === PlanService) {
        return { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }) };
      }
      if (entity === Eventuality) {
        return {
          create: vi.fn((d) => ({ id: 'evt-warn-1', ...d })),
          save: vi.fn(async (d) => d),
        };
      }
      return { find: vi.fn().mockResolvedValue([]) };
    });

    const result = await service.requestHospitalization({
      personId: 'person-uuid-1',
      contractPersonId: 'cp-uuid-1',
      clinicName: 'Clínica Ávila',
      admissionReason: 'Observación',
      medicalServiceId: 'srv-hosp',
    });

    expect(result.status).toBe(EventualityStatus.PENDING_APPROVAL);
    expect(result.eligibilityWarnings).toHaveLength(2);
    expect(result.eligibilityWarnings!.map((w) => w.code)).toEqual([
      'REACTIVATION_WAITING_PERIOD',
      'SERVICE_EXCLUDED',
    ]);
  });

  it('debe rechazar si el contrato no se encuentra activo', async () => {
    const mockContractPerson = {
      id: 'cp-uuid-1',
      person: { id: 'person-uuid-1' },
      contract: {
        id: 'contract-uuid-1',
        status: 'SUSPENDED',
      },
    };

    mockEm.getRepository.mockReturnValue({
      findOne: vi.fn().mockResolvedValue(mockContractPerson),
    });

    await expect(
      service.requestHospitalization({
        personId: 'person-uuid-1',
        contractPersonId: 'cp-uuid-1',
        clinicName: 'Clínica',
        admissionReason: 'Motivo',
      }),
    ).rejects.toThrow('El contrato no se encuentra activo');
  });

  it('debe convertir las solicitudes de servicio pasadas en serviceRequestIds', async () => {
    const mockContractPerson = {
      id: 'cp-uuid-1',
      person: { id: 'person-uuid-1', name: 'Maria Gomez' },
      contract: { id: 'c-1', status: ContractStatus.ACTIVE },
    };

    const mockSavedEventuality = {
      id: 'evt-uuid-child',
      type: EventualityType.HOSPITALIZATION,
      status: EventualityStatus.PENDING_APPROVAL,
    };

    const mockRequests = [
      { id: 'req-1', status: ServiceRequestStatus.PENDING, childEventualityId: null },
      { id: 'req-2', status: ServiceRequestStatus.PENDING, childEventualityId: null },
    ];

    const cpRepo = { findOne: vi.fn().mockResolvedValue(mockContractPerson) };
    const evtRepo = {
      create: vi.fn().mockReturnValue(mockSavedEventuality),
      save: vi.fn().mockResolvedValue(mockSavedEventuality),
    };
    const srRepo = {
      findBy: vi.fn().mockResolvedValue(mockRequests),
      save: vi.fn().mockResolvedValue(mockRequests),
    };

    mockEm.getRepository.mockImplementation((entity: unknown) => {
      if (entity === ContractPerson) return cpRepo;
      if (entity === ContractPersonExclusion) return { find: vi.fn().mockResolvedValue([]) };
      if (entity === EventualityServiceRequest) return srRepo;
      return evtRepo;
    });

    await service.requestHospitalization({
      personId: 'person-uuid-1',
      contractPersonId: 'cp-uuid-1',
      clinicName: 'Clínica',
      admissionReason: 'Hospitalización derivada',
      serviceRequestIds: ['req-1', 'req-2'],
    });

    expect(srRepo.save).toHaveBeenCalled();
    expect(mockRequests[0].status).toBe(ServiceRequestStatus.CONVERTED);
    expect(mockRequests[0].childEventualityId).toBe('evt-uuid-child');
  });
});
