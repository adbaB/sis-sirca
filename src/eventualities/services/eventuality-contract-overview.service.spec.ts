import { describe, expect, it, vi } from 'vitest';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';
import { EventualityContractOverviewService } from './eventuality-contract-overview.service';

function createQueryBuilderMock<T>(rawOrPaginatedResult: T[]) {
  const qb = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    setParameters: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getRawMany: vi.fn().mockResolvedValue(rawOrPaginatedResult),
    getManyAndCount: vi.fn().mockResolvedValue([rawOrPaginatedResult, rawOrPaginatedResult.length]),
  };
  return qb;
}

describe('EventualityContractOverviewService', () => {
  it('throws EntityNotFoundException when contract does not exist', async () => {
    const contractRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const service = new EventualityContractOverviewService(
      contractRepo as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(service.getContractOverview('missing-id')).rejects.toBeInstanceOf(
      EntityNotFoundException,
    );
  });

  it('returns zeroed summary when contract has no affiliates without querying eventualities', async () => {
    const contractRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'c-1',
        code: 'CTR-001',
        status: 'ACTIVE',
        contractType: 'INDIVIDUAL',
      }),
    };
    const cpRepo = { find: vi.fn().mockResolvedValue([]) };
    const periodRepo = { find: vi.fn() };
    const eventualityRepo = { createQueryBuilder: vi.fn() };

    const service = new EventualityContractOverviewService(
      contractRepo as never,
      cpRepo as never,
      periodRepo as never,
      eventualityRepo as never,
    );

    const res = await service.getContractOverview('c-1');
    expect(res.affiliates).toEqual([]);
    expect(res.summary.totalAffiliates).toBe(0);
    expect(eventualityRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('aggregates coverage, projected fallback, and orders affiliates by descending temperature', async () => {
    const contractRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'c-1',
        code: 'CTR-001',
        status: 'ACTIVE',
        contractType: 'INDIVIDUAL',
        affiliationDate: '2026-01-01',
      }),
    };
    const cpRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: 'cp-cold',
          role: 'TITULAR',
          relationship: null,
          isBillingOwner: true,
          affiliationDate: '2026-01-01',
          plan: { name: 'Básico', coverage: 1000 },
          person: { id: 'p-1', name: 'Ana Gómez', typeIdentityCard: 'V', identityCard: '111' },
        },
        {
          id: 'cp-hot',
          role: 'AFILIADO',
          relationship: 'HIJO',
          isBillingOwner: false,
          affiliationDate: '2026-01-01',
          plan: { name: 'Integral', coverage: 2000 },
          person: { id: 'p-2', name: 'Carlos Pérez', typeIdentityCard: 'V', identityCard: '222' },
        },
      ]),
    };
    const periodRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: 'per-hot',
          contractPersonId: 'cp-hot',
          periodNumber: 1,
          startDate: '2026-01-01',
          expirationDate: '2027-01-01',
          status: 'ACTIVE',
          initialCoverage: 2000,
          consumedCoverage: 1100,
          reservedCoverage: 200,
          remainingCoverage: 700,
        },
      ]),
    };

    const aggQb = createQueryBuilderMock([
      {
        contract_person_id: 'cp-hot',
        total_valid: 4,
        active_count: 1,
        closed_count: 3,
        recent_90d_count: 3,
        emergency_count: 1,
        hospitalization_count: 0,
        aps_count: 2,
        consultation_count: 1,
        study_count: 0,
        total_cost: 1500,
        total_coverage_deducted: 1100,
        total_reserved_amount: 200,
        last_eventuality_at: '2026-12-01T12:00:00.000Z',
      },
    ]);
    const periodCountQb = createQueryBuilderMock([
      { coverage_period_id: 'per-hot', total_valid: 4 },
    ]);

    const eventualityRepo = {
      createQueryBuilder: vi.fn().mockReturnValueOnce(aggQb).mockReturnValueOnce(periodCountQb),
    };

    const service = new EventualityContractOverviewService(
      contractRepo as never,
      cpRepo as never,
      periodRepo as never,
      eventualityRepo as never,
    );

    const res = await service.getContractOverview('c-1');
    expect(res.affiliates).toHaveLength(2);
    expect(res.affiliates[0].contractPersonId).toBe('cp-hot');
    expect(res.affiliates[0].temperature.level).toBe('HOT');
    expect(res.affiliates[1].contractPersonId).toBe('cp-cold');
    expect(res.affiliates[1].activePeriod.isProjected).toBe(true);
    expect(res.affiliates[1].activePeriod.remainingCoverage).toBe(1000);
    expect(res.summary.totalInitialCoverage).toBe(3000);
    expect(res.summary.totalConsumedCoverage).toBe(1100);
    expect(res.summary.totalReservedCoverage).toBe(200);
    expect(res.summary.totalRemainingCoverage).toBe(1700);
    expect(res.summary.recurrentAffiliatesCount).toBe(1);
  });

  it('throws EntityNotFoundException in getAffiliateEventualities if affiliate does not belong to contract', async () => {
    const cpRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const service = new EventualityContractOverviewService(
      {} as never,
      cpRepo as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.getAffiliateEventualities('c-1', 'cp-other', { page: 1, limit: 10 }),
    ).rejects.toBeInstanceOf(EntityNotFoundException);
  });

  it('returns paginated affiliate eventualities without PHI fields', async () => {
    const cpRepo = { findOne: vi.fn().mockResolvedValue({ id: 'cp-1' }) };
    const listQb = createQueryBuilderMock([
      {
        id: 'ev-1',
        claimNumber: 'SIN-001',
        type: EventualityType.CONSULTATION,
        status: EventualityStatus.CLOSED,
        clinicName: 'Clínica Central',
        admissionDate: null,
        dischargeDate: null,
        createdAt: new Date('2026-12-01T10:00:00Z'),
        closedAt: new Date('2026-12-02T10:00:00Z'),
        totalCost: 120,
        totalCoverageDeducted: 100,
        reservedCoverageAmount: 0,
        coveragePeriodId: 'per-1',
        coveragePeriod: { periodNumber: 1 },
        doctor: { firstName: 'María', lastName: 'López' },
        medicalService: { name: 'Cardiología' },
        isMedicalFollowUp: false,
        requiresApproval: false,
      },
    ]);
    const eventualityRepo = { createQueryBuilder: vi.fn().mockReturnValue(listQb) };
    const service = new EventualityContractOverviewService(
      {} as never,
      cpRepo as never,
      {} as never,
      eventualityRepo as never,
    );

    const res = await service.getAffiliateEventualities('c-1', 'cp-1', { page: 1, limit: 10 });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].doctorName).toBe('María López');
    expect(res.data[0].medicalServiceName).toBe('Cardiología');
    expect(res.data[0]).not.toHaveProperty('medicalReport');
  });
});
