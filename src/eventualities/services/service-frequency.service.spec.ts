import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import { requestContextStorage } from '../../common/context/request-context';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { PlanService, PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { User } from '../../users/entities/user.entity';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { ServiceFrequencyService } from './service-frequency.service';

describe('ServiceFrequencyService', () => {
  let service: ServiceFrequencyService;
  let usedCountMock: ReturnType<typeof vi.fn>;
  let planServiceFindMock: ReturnType<typeof vi.fn>;
  let userFindOneMock: ReturnType<typeof vi.fn>;
  let mockDataSource: Partial<DataSource>;

  const baseCp = {
    id: 'cp-1',
    plan: { id: 'plan-1', name: 'Plan Oro' },
  } as unknown as ContractPerson;

  beforeEach(() => {
    usedCountMock = vi.fn().mockResolvedValue(0);
    planServiceFindMock = vi.fn().mockResolvedValue([]);
    userFindOneMock = vi.fn().mockResolvedValue(null);

    const qbMock = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getCount: usedCountMock,
    };

    const mockManager = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === PlanService) return { find: planServiceFindMock };
        if (entity === Eventuality) return { createQueryBuilder: vi.fn(() => qbMock) };
        if (entity === User) return { findOne: userFindOneMock };
        return {};
      }),
    };

    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        manager: mockManager,
      }),
    };

    service = new ServiceFrequencyService(mockDataSource as DataSource);
  });

  it('exempts EMERGENCY and HOSPITALIZATION even when limitQuantity is exhausted', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-1',
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 1,
        medicalService: { name: 'Laboratorio' },
      },
    ]);
    usedCountMock.mockResolvedValue(5);

    for (const type of [EventualityType.EMERGENCY, EventualityType.HOSPITALIZATION]) {
      const res = await service.assertWithinFrequencyLimit({
        contractPerson: baseCp,
        coveragePeriodId: 'period-1',
        eventualityType: type,
        medicalServiceIds: ['srv-1'],
      });
      expect(res.overrideNote).toBeNull();
    }
    expect(usedCountMock).not.toHaveBeenCalled();
  });

  it('blocks ambulatory types (APS, CONSULTATION, STUDY) when MONTHLY or ANNUAL limit is reached', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-eco',
        limitType: PlanServiceLimitType.MONTHLY,
        limitQuantity: 2,
        medicalService: { name: 'Eco Abdominal' },
      },
    ]);
    usedCountMock.mockResolvedValue(2);

    await expect(
      service.assertWithinFrequencyLimit({
        contractPerson: baseCp,
        coveragePeriodId: 'period-1',
        eventualityType: EventualityType.STUDY,
        medicalServiceIds: ['srv-eco'],
      }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('throws SERVICE_FREQUENCY_LIMIT_EXCEEDED with usage details', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-eco',
        limitType: PlanServiceLimitType.MONTHLY,
        limitQuantity: 2,
        medicalService: { name: 'Eco Abdominal' },
      },
    ]);
    usedCountMock.mockResolvedValue(3);

    await expect(
      service.assertWithinFrequencyLimit({
        contractPerson: baseCp,
        coveragePeriodId: 'period-1',
        eventualityType: EventualityType.STUDY,
        medicalServiceIds: ['srv-eco'],
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SERVICE_FREQUENCY_LIMIT_EXCEEDED,
      details: {
        medicalServiceId: 'srv-eco',
        usedCount: 3,
        limitQuantity: 2,
        limitType: PlanServiceLimitType.MONTHLY,
      },
    });
  });

  it('allows ambulatory type when usedCount is below limitQuantity', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-cons',
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 3,
        medicalService: { name: 'Consulta Cardiología' },
      },
    ]);
    usedCountMock.mockResolvedValue(2);

    const res = await service.assertWithinFrequencyLimit({
      contractPerson: baseCp,
      coveragePeriodId: 'period-1',
      eventualityType: EventualityType.CONSULTATION,
      medicalServiceIds: ['srv-cons'],
    });
    expect(res.overrideNote).toBeNull();
  });

  it('allows administrative override when user has override:service-limits and provides reason', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-eco',
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 1,
        medicalService: { name: 'Eco Abdominal' },
      },
    ]);
    usedCountMock.mockResolvedValue(1);
    userFindOneMock.mockResolvedValue({
      id: 'user-admin',
      role: { permissions: [{ name: 'override:service-limits' }] },
    });

    const ctx = {
      queryRunner: mockDataSource.createQueryRunner!(),
      requestId: 'req-1',
      startTime: Date.now(),
      user: { userId: 'user-admin', roleId: 'role-admin' },
    };

    const res = await requestContextStorage.run(ctx, () =>
      service.assertWithinFrequencyLimit({
        contractPerson: baseCp,
        coveragePeriodId: 'period-1',
        eventualityType: EventualityType.STUDY,
        medicalServiceIds: ['srv-eco'],
        overrideFrequencyLimit: true,
        frequencyOverrideReason: 'Caso clínico excepcional autorizado',
      }),
    );

    expect(res.overrideNote).toContain('Caso clínico excepcional autorizado');
  });

  it('rejects override with UnauthorizedDomainException when user lacks permission', async () => {
    planServiceFindMock.mockResolvedValue([
      {
        medicalServiceId: 'srv-eco',
        limitType: PlanServiceLimitType.ANNUAL,
        limitQuantity: 1,
        medicalService: { name: 'Eco Abdominal' },
      },
    ]);
    usedCountMock.mockResolvedValue(1);
    userFindOneMock.mockResolvedValue({
      id: 'user-op',
      role: { permissions: [{ name: 'create:eventualities' }] },
    });

    const ctx = {
      queryRunner: mockDataSource.createQueryRunner!(),
      requestId: 'req-2',
      startTime: Date.now(),
      user: { userId: 'user-op', roleId: 'role-op' },
    };

    await expect(
      requestContextStorage.run(ctx, () =>
        service.assertWithinFrequencyLimit({
          contractPerson: baseCp,
          coveragePeriodId: 'period-1',
          eventualityType: EventualityType.APS,
          medicalServiceIds: ['srv-eco'],
          overrideFrequencyLimit: true,
          frequencyOverrideReason: 'Autorizado',
        }),
      ),
    ).rejects.toThrow(UnauthorizedDomainException);
  });
});
