import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { Person } from '../../persons/entities/person.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
  ServiceRequestType,
} from '../entities/eventuality-service-request.entity';
import { EventualityHospitalizationService } from './eventuality-hospitalization.service';
import { ServiceFrequencyService } from './service-frequency.service';
import { EventualityStudyService } from './eventuality-study.service';

vi.mock('../helpers/claim-number-generator.helper', () => ({
  generateClaimNumber: vi.fn().mockResolvedValue({ claimNumber: '2026000555' }),
}));

describe('EventualityStudyService', () => {
  let service: EventualityStudyService;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;
  let mockDataSource: Partial<DataSource>;
  let mockCoveragePeriodService: Partial<CoveragePeriodService>;
  let mockSystemSettingsService: Partial<SystemSettingsService>;
  let mockHospitalizationService: Partial<EventualityHospitalizationService>;
  let mockFrequencyService: Partial<ServiceFrequencyService>;

  beforeEach(() => {
    repos = new Map();
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn(),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => ({ id: 'new-id', ...d })),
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

    mockCoveragePeriodService = {
      getOrCreateActivePeriod: vi.fn().mockResolvedValue({
        id: 'period-1',
        remainingCoverage: 1000,
      }),
      lockCoverageAmount: vi.fn().mockResolvedValue({}),
    };

    mockSystemSettingsService = {
      getNumeric: vi.fn().mockResolvedValue(2.0),
    };

    mockHospitalizationService = {
      requestHospitalization: vi.fn().mockResolvedValue({
        id: 'hosp-1',
        type: EventualityType.HOSPITALIZATION,
      }),
    };

    mockFrequencyService = {
      assertWithinFrequencyLimit: vi.fn().mockResolvedValue({ overrideNote: null }),
    };

    service = new EventualityStudyService(
      mockDataSource as DataSource,
      mockCoveragePeriodService as CoveragePeriodService,
      mockSystemSettingsService as SystemSettingsService,
      mockHospitalizationService as EventualityHospitalizationService,
      mockFrequencyService as ServiceFrequencyService,
    );
  });

  it('createGeneralEventuality with STUDY persists medicalServiceId, sets SCHEDULED, and preloads EventualityExtractionDetail', async () => {
    repos.set(Person, { findOne: vi.fn().mockResolvedValue({ id: 'person-1', name: 'Ana' }) });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        contract: { id: 'c-1', status: ContractStatus.ACTIVE },
        plan: { id: 'plan-1', name: 'Oro', profitFactor: 2.0 },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi.fn().mockResolvedValue({
        id: 'srv-eco',
        name: 'Eco Abdominal',
        categoryId: 'cat-img',
        cost: 30,
        salePrice: 60,
      }),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }) });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });

    const detailSave = vi.fn(async (d) => d);
    repos.set(EventualityExtractionDetail, {
      create: vi.fn((d) => d),
      save: detailSave,
    });

    const created = await service.createGeneralEventuality({
      personId: 'person-1',
      contractPersonId: 'cp-1',
      type: EventualityType.STUDY,
      medicalServiceId: 'srv-eco',
    });

    expect(created.status).toBe(EventualityStatus.SCHEDULED);
    expect(created.medicalServiceId).toBe('srv-eco');
    expect(mockFrequencyService.assertWithinFrequencyLimit).toHaveBeenCalled();
    expect(detailSave).toHaveBeenCalledWith([
      expect.objectContaining({
        medicalServiceId: 'srv-eco',
        itemName: 'Eco Abdominal',
        unitCost: 30,
        calculatedSalePrice: 60,
      }),
    ]);
  });

  it('createFromRequests groups mixed LABORATORY, IMAGING, and SPECIAL_STUDY into one STUDY eventuality', async () => {
    const reqs = [
      {
        id: 'req-1',
        personId: 'person-1',
        contractPersonId: 'cp-1',
        eventualityId: 'evt-aps',
        requestType: ServiceRequestType.LABORATORY,
        status: ServiceRequestStatus.PENDING,
        medicalServiceId: 'srv-lab',
        serviceName: 'Perfil 20',
        medicalService: { id: 'srv-lab', name: 'Perfil 20', cost: 20, salePrice: 40 },
      },
      {
        id: 'req-2',
        personId: 'person-1',
        contractPersonId: 'cp-1',
        eventualityId: 'evt-aps',
        requestType: ServiceRequestType.IMAGING,
        status: ServiceRequestStatus.PENDING,
        medicalServiceId: 'srv-img',
        serviceName: 'Rx Tórax',
        medicalService: { id: 'srv-img', name: 'Rx Tórax', cost: 25, salePrice: 50 },
      },
      {
        id: 'req-3',
        personId: 'person-1',
        contractPersonId: 'cp-1',
        eventualityId: 'evt-aps',
        requestType: ServiceRequestType.SPECIAL_STUDY,
        status: ServiceRequestStatus.PENDING,
        medicalServiceId: 'srv-esp',
        serviceName: 'Electrocardiograma',
        medicalService: { id: 'srv-esp', name: 'Electrocardiograma', cost: 15, salePrice: 30 },
      },
    ];

    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue(reqs),
      save: vi.fn(async (d) => d),
    });
    repos.set(Person, { findOne: vi.fn().mockResolvedValue({ id: 'person-1' }) });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        contract: { id: 'c-1', status: ContractStatus.ACTIVE },
        plan: { id: 'plan-1', name: 'Oro', profitFactor: 2.0 },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        name: where.id,
        categoryId: 'cat-1',
        cost: 20,
      })),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }) });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });

    const detailSave = vi.fn(async (d) => d);
    repos.set(EventualityExtractionDetail, {
      create: vi.fn((d) => d),
      save: detailSave,
    });

    const child = await service.createFromRequests({
      requestIds: ['req-1', 'req-2', 'req-3'],
      type: EventualityType.STUDY,
    });

    expect(child.type).toBe(EventualityType.STUDY);
    expect(child.status).toBe(EventualityStatus.SCHEDULED);
    expect(detailSave).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ medicalServiceId: 'srv-lab', itemName: 'Perfil 20' }),
        expect.objectContaining({ medicalServiceId: 'srv-img', itemName: 'Rx Tórax' }),
        expect.objectContaining({ medicalServiceId: 'srv-esp', itemName: 'Electrocardiograma' }),
      ]),
    );
    expect(reqs.every((r) => r.status === ServiceRequestStatus.CONVERTED)).toBe(true);
  });

  it('propagates frequency limit error when ambulatory STUDY limit is exceeded', async () => {
    repos.set(Person, { findOne: vi.fn().mockResolvedValue({ id: 'person-1' }) });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        contract: { id: 'c-1', status: ContractStatus.ACTIVE },
        plan: { id: 'plan-1', name: 'Oro' },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi
        .fn()
        .mockResolvedValue({ id: 'srv-eco', name: 'Eco', categoryId: 'cat-1', cost: 20 }),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }) });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });
    vi.mocked(mockFrequencyService.assertWithinFrequencyLimit!).mockRejectedValueOnce(
      new InvalidDomainOperationException('Se alcanzó el límite'),
    );

    await expect(
      service.createGeneralEventuality({
        personId: 'person-1',
        contractPersonId: 'cp-1',
        type: EventualityType.STUDY,
        medicalServiceId: 'srv-eco',
      }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('createGeneralEventuality rejects EXCLUDED medical service', async () => {
    repos.set(Person, { findOne: vi.fn().mockResolvedValue({ id: 'person-1' }) });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        contract: { id: 'c-1', status: ContractStatus.ACTIVE },
        plan: { id: 'plan-1', name: 'Oro' },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi
        .fn()
        .mockResolvedValue({ id: 'srv-eco', name: 'Eco', categoryId: 'cat-img', cost: 20 }),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }) });
    repos.set(ContractPersonExclusion, {
      find: vi
        .fn()
        .mockResolvedValue([
          { medicalServiceId: null, serviceCategoryId: 'cat-img', reason: 'Excluido' },
        ]),
    });

    await expect(
      service.createGeneralEventuality({
        personId: 'person-1',
        contractPersonId: 'cp-1',
        type: EventualityType.STUDY,
        medicalServiceId: 'srv-eco',
      }),
    ).rejects.toThrow('EXCLUIDO');
  });

  it('createFromRequests rejects service in waiting period', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    repos.set(EventualityServiceRequest, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'req-1',
          personId: 'person-1',
          contractPersonId: 'cp-1',
          eventualityId: 'evt-aps',
          requestType: ServiceRequestType.LABORATORY,
          status: ServiceRequestStatus.PENDING,
          medicalServiceId: 'srv-lab',
          serviceName: 'Perfil 20',
        },
      ]),
    });
    repos.set(Person, { findOne: vi.fn().mockResolvedValue({ id: 'person-1' }) });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: yesterday,
        contract: { id: 'c-1', status: ContractStatus.ACTIVE },
        plan: { id: 'plan-1', name: 'Oro' },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi
        .fn()
        .mockResolvedValue({ id: 'srv-lab', name: 'Perfil 20', categoryId: 'cat-lab', cost: 25 }),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 45 }) });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });

    await expect(
      service.createFromRequests({ requestIds: ['req-1'], type: EventualityType.STUDY }),
    ).rejects.toThrow('período de carencia');
  });
});
