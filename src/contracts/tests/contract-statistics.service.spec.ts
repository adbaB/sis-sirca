import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { AffiliationHistory } from '../entities/affiliation-history.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { ContractQueryRepository } from '../repositories/contract-query.repository';
import { ContractStatisticsService } from '../services/contract-statistics.service';

describe('ContractStatisticsService', () => {
  let service: ContractStatisticsService;
  let queryRepository: jest.Mocked<ContractQueryRepository>;
  let affiliationHistoryRepository: jest.Mocked<Repository<AffiliationHistory>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractStatisticsService,
        {
          provide: ContractQueryRepository,
          useValue: {
            buildTargetBillingMonth: jest.fn().mockImplementation(({ month, year }) => {
              if (month && year) return `${year}-${String(month).padStart(2, '0')}`;
              return undefined;
            }),
            findContractsForPipeline: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(AffiliationHistory),
          useValue: {
            createQueryBuilder: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ContractStatisticsService>(ContractStatisticsService);
    queryRepository = module.get(ContractQueryRepository);
    affiliationHistoryRepository = module.get(getRepositoryToken(AffiliationHistory));
  }, 30000);

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getPipelineStats', () => {
    it('should calculate monthly stats when month and year provided', async () => {
      const mockContract = {
        id: 'c-1',
        monthlyAmount: 50,
        invoices: [
          {
            billingMonth: '2026-08',
            baseAmount: 50,
            totalAmount: 50,
            paidAmount: 50,
            status: 'PAID',
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([mockContract]);

      const res = await service.getPipelineStats(undefined, '08', '2026');

      expect(res.stats.totalPipeline).toBe(50);
      expect(res.stats.totalCollected).toBe(50);
      expect(res.counts.paid).toBe(1);
    });

    it('should accumulate all invoices when contract has multiple invoices in the same month', async () => {
      const mockContract = {
        id: 'c-multi',
        monthlyAmount: 50,
        invoices: [
          {
            billingMonth: '2026-08',
            baseAmount: 0,
            totalAmount: 38,
            paidAmount: 38,
            status: 'PAID',
            payments: [],
          },
          {
            billingMonth: '2026-08',
            baseAmount: 50,
            totalAmount: 50,
            paidAmount: 50,
            status: 'PAID',
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([mockContract]);

      const res = await service.getPipelineStats(undefined, '08', '2026');

      expect(res.stats.totalPipeline).toBe(88);
      expect(res.stats.totalCollected).toBe(88);
      expect(res.stats.baseRecurring).toBe(50);
      expect(res.counts.paid).toBe(2);
    });

    it('should calculate cumulative stats when no month/year provided', async () => {
      const mockContract = {
        id: 'c-1',
        monthlyAmount: 75,
        invoices: [
          {
            status: 'PENDING',
            totalAmount: 75,
            paidAmount: 0,
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([mockContract]);

      const res = await service.getPipelineStats();

      expect(res.stats.totalPipeline).toBe(75);
      expect(res.stats.totalPending).toBe(75);
      expect(res.counts.pending).toBe(1);
    });

    it('should throw BadRequestException when month is provided without year', async () => {
      await expect(service.getPipelineStats(undefined, '08', undefined)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when year is provided without month', async () => {
      await expect(service.getPipelineStats(undefined, undefined, '2026')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when month is out of range', async () => {
      await expect(service.getPipelineStats(undefined, '13', '2026')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.getPipelineStats(undefined, '0', '2026')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when year is out of range', async () => {
      await expect(service.getPipelineStats(undefined, '08', '1800')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw BadRequestException when month or year are fractional', async () => {
      await expect(service.getPipelineStats(undefined, 1.5, 2026)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.getPipelineStats(undefined, 8, 2026.5)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should pass includeInactive=false and omit comparison by default', async () => {
      const mockContract = {
        id: 'c-active',
        status: ContractStatus.ACTIVE,
        monthlyAmount: 50,
        invoices: [
          {
            billingMonth: '2026-08',
            baseAmount: 50,
            totalAmount: 50,
            paidAmount: 50,
            status: 'PAID',
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([mockContract]);

      const res = await service.getPipelineStats(undefined, '08', '2026');

      expect(queryRepository.findContractsForPipeline).toHaveBeenCalledWith(
        undefined,
        '2026-08',
        false,
      );
      expect(res.comparison).toBeUndefined();
      expect(res.stats.totalPipeline).toBe(50);
    });

    it('should separate active and inactive contracts in comparison when includeInactive is true', async () => {
      const activeContract = {
        id: 'c-active',
        status: ContractStatus.ACTIVE,
        monthlyAmount: 100,
        invoices: [
          {
            billingMonth: '2026-08',
            baseAmount: 100,
            totalAmount: 100.1,
            paidAmount: 100.1,
            retentionAmount: 0,
            status: 'PAID',
            payments: [],
          },
        ],
      } as unknown as Contract;

      const inactiveContract = {
        id: 'c-inactive',
        status: ContractStatus.INACTIVE,
        monthlyAmount: 50,
        invoices: [
          {
            billingMonth: '2026-08',
            baseAmount: 50,
            totalAmount: 50.2,
            paidAmount: 20,
            retentionAmount: 5.05,
            status: 'PARTIAL',
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([
        activeContract,
        inactiveContract,
      ]);

      const res = await service.getPipelineStats(undefined, '08', '2026', true);

      expect(queryRepository.findContractsForPipeline).toHaveBeenCalledWith(
        undefined,
        '2026-08',
        true,
      );
      expect(res.stats.totalPipeline).toBe(150.3);
      expect(res.stats.totalCollected).toBe(120.1);
      expect(res.stats.totalPending).toBe(25.15);
      expect(res.stats.totalRetention).toBe(5.05);
      expect(res.counts.paid).toBe(1);
      expect(res.counts.partial).toBe(1);

      expect(res.comparison).toBeDefined();
      expect(res.comparison!.active.contractsCount).toBe(1);
      expect(res.comparison!.active.stats.totalPipeline).toBe(100.1);
      expect(res.comparison!.active.counts.paid).toBe(1);
      expect(res.comparison!.inactive.contractsCount).toBe(1);
      expect(res.comparison!.inactive.stats.totalPipeline).toBe(50.2);
      expect(res.comparison!.inactive.stats.totalCollected).toBe(20);
      expect(res.comparison!.inactive.stats.totalPending).toBe(25.15);
      expect(res.comparison!.inactive.counts.partial).toBe(1);
    });

    it('should ignore INACTIVE contracts without invoices in cumulative mode', async () => {
      const inactiveWithoutInvoices = {
        id: 'c-inactive-empty',
        status: ContractStatus.INACTIVE,
        monthlyAmount: 999,
        invoices: [],
      } as unknown as Contract;

      const activeContract = {
        id: 'c-active',
        status: ContractStatus.ACTIVE,
        monthlyAmount: 75,
        invoices: [
          {
            status: 'PENDING',
            totalAmount: 75,
            paidAmount: 0,
            payments: [],
          },
        ],
      } as unknown as Contract;

      queryRepository.findContractsForPipeline.mockResolvedValue([
        inactiveWithoutInvoices,
        activeContract,
      ]);

      const res = await service.getPipelineStats(undefined, undefined, undefined, true);

      expect(res.stats.totalPipeline).toBe(75);
      expect(res.stats.totalPending).toBe(75);
      expect(res.comparison!.active.contractsCount).toBe(1);
      expect(res.comparison!.inactive.contractsCount).toBe(0);
    });
  });

  describe('getAffiliationStats', () => {
    it('should aggregate history stats in billing mode', async () => {
      const mockQb = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({
          new_affiliations: '10',
          disaffiliations: '2',
          revenue_gained: '300.00',
          revenue_lost: '60.00',
        }),
      };

      affiliationHistoryRepository.createQueryBuilder.mockReturnValue(
        mockQb as unknown as SelectQueryBuilder<AffiliationHistory>,
      );

      const res = await service.getAffiliationStats(8, 2026, 'billing');

      expect(mockQb.andWhere).toHaveBeenCalledWith('h.is_reverted = false');

      expect(res.newAffiliations).toBe(10);
      expect(res.disaffiliations).toBe(2);
      expect(res.netChange).toBe(8);
      expect(res.netRevenueChange).toBe(240);
    });
  });
});
