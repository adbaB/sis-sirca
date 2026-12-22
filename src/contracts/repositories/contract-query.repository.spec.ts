import { describe, it, expect, vi } from 'vitest';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { ContractQueryRepository } from './contract-query.repository';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { RenewalPhase } from '../dto/find-renewals.dto';
import { ContractStage } from '../enums/contract-stage.enum';

describe('ContractQueryRepository', () => {
  it('findRenewalsPaginated applies addSelect and orders by effective_expiration for PENDING_RENEWAL', async () => {
    const qbMock = {
      leftJoin: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ expiringSoon: '5', pendingRenewal: '10' }),
      addSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    } as unknown as SelectQueryBuilder<Contract>;
    const repoMock = {
      createQueryBuilder: vi.fn().mockReturnValue(qbMock),
    } as unknown as Repository<Contract>;
    const repository = new ContractQueryRepository(repoMock);
    const result = await repository.findRenewalsPaginated({
      phase: RenewalPhase.PENDING_RENEWAL,
      page: 1,
      limit: 10,
    });

    expect(qbMock.addSelect).toHaveBeenCalledWith(
      expect.stringContaining('COALESCE(contract.expiration_date'),
      'effective_expiration',
    );
    expect(qbMock.orderBy).toHaveBeenCalledWith('effective_expiration', 'DESC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('contract.affiliationDate', 'DESC');
    expect(result.counts).toEqual({ expiringSoon: 5, pendingRenewal: 10 });
  });

  it('findRenewalsPaginated applies addSelect and orders by effective_expiration ASC for EXPIRING_SOON', async () => {
    const qbMock = {
      leftJoin: vi.fn().mockReturnThis(),
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue({ expiringSoon: '3', pendingRenewal: '7' }),
      addSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    } as unknown as SelectQueryBuilder<Contract>;
    const repoMock = {
      createQueryBuilder: vi.fn().mockReturnValue(qbMock),
    } as unknown as Repository<Contract>;
    const repository = new ContractQueryRepository(repoMock);
    const result = await repository.findRenewalsPaginated({
      phase: RenewalPhase.EXPIRING_SOON,
      page: 1,
      limit: 10,
    });

    expect(qbMock.addSelect).toHaveBeenCalledWith(
      expect.stringContaining('COALESCE(contract.expiration_date'),
      'effective_expiration',
    );
    expect(qbMock.orderBy).toHaveBeenCalledWith('effective_expiration', 'ASC');
    expect(qbMock.addOrderBy).toHaveBeenCalledWith('contract.affiliationDate', 'ASC');
    expect(result.counts).toEqual({ expiringSoon: 3, pendingRenewal: 7 });
  });

  it('findContractsForPipeline filters only ACTIVE and SUSPENDED when includeInactive is false', async () => {
    const qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    } as unknown as SelectQueryBuilder<Contract>;
    const repoMock = {
      createQueryBuilder: vi.fn().mockReturnValue(qbMock),
    } as unknown as Repository<Contract>;
    const repository = new ContractQueryRepository(repoMock);

    await repository.findContractsForPipeline(undefined, '2026-10', false);

    expect(qbMock.andWhere).toHaveBeenCalledWith("contract.status IN ('ACTIVE', 'SUSPENDED')");
  });

  it('findContractsForPipeline includes INACTIVE with EXISTS invoice filter when targetBillingMonth is provided', async () => {
    const qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    } as unknown as SelectQueryBuilder<Contract>;
    const repoMock = {
      createQueryBuilder: vi.fn().mockReturnValue(qbMock),
    } as unknown as Repository<Contract>;
    const repository = new ContractQueryRepository(repoMock);

    await repository.findContractsForPipeline('adv-1', '2026-10', true);

    expect(qbMock.andWhere).toHaveBeenCalledWith(
      expect.stringContaining("contract.status = 'INACTIVE' AND EXISTS"),
      { targetBillingMonth: '2026-10' },
    );
    expect(qbMock.andWhere).toHaveBeenCalledWith('contract.advisor_id = :advisorId', {
      advisorId: 'adv-1',
    });
  });

  it('findContractsForPipeline includes all three statuses when includeInactive is true without targetBillingMonth', async () => {
    const qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
    } as unknown as SelectQueryBuilder<Contract>;
    const repoMock = {
      createQueryBuilder: vi.fn().mockReturnValue(qbMock),
    } as unknown as Repository<Contract>;
    const repository = new ContractQueryRepository(repoMock);

    await repository.findContractsForPipeline(undefined, undefined, true);

    expect(qbMock.andWhere).toHaveBeenCalledWith(
      "contract.status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')",
    );
  });

  it('findAllPaginated respects includeInactive flag when filtering by stage', async () => {
    const createQb = () =>
      ({
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        setParameter: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
      }) as unknown as SelectQueryBuilder<Contract>;

    const qbDefault = createQb();
    const repoDefault = {
      createQueryBuilder: vi.fn().mockReturnValue(qbDefault),
    } as unknown as Repository<Contract>;
    const repositoryDefault = new ContractQueryRepository(repoDefault);
    await repositoryDefault.findAllPaginated({
      page: 1,
      limit: 10,
      stage: ContractStage.PAID,
      month: '10',
      year: '2026',
    });
    expect(qbDefault.andWhere).toHaveBeenCalledWith("contract.status IN ('ACTIVE', 'SUSPENDED')");

    const qbWithInactive = createQb();
    const repoWithInactive = {
      createQueryBuilder: vi.fn().mockReturnValue(qbWithInactive),
    } as unknown as Repository<Contract>;
    const repositoryWithInactive = new ContractQueryRepository(repoWithInactive);
    await repositoryWithInactive.findAllPaginated({
      page: 1,
      limit: 10,
      stage: ContractStage.PAID,
      month: '10',
      year: '2026',
      includeInactive: true,
    });
    expect(qbWithInactive.andWhere).toHaveBeenCalledWith(
      "contract.status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')",
    );
    expect(ContractStatus.INACTIVE).toBe('INACTIVE');
  });
});
