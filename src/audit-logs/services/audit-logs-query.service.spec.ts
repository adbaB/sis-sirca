import type { Repository } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import type { User } from '../../users/entities/user.entity';
import type { AuditLog } from '../entities/audit-log.entity';
import { AuditLogsQueryService } from './audit-logs-query.service';

describe('AuditLogsQueryService', () => {
  it('applies Caracas date bounds and indexed filters when querying audit logs', async () => {
    const qb = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    const auditRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      findOne: jest.fn(),
    } as unknown as Repository<AuditLog>;

    const userRepo = { find: jest.fn() } as unknown as Repository<User>;
    const service = new AuditLogsQueryService(auditRepo, userRepo);

    const result = await service.findAll({
      page: 1,
      limit: 25,
      from: '2026-12-01',
      to: '2026-12-15',
      module: 'PAYMENTS',
      status: 'SUCCESS',
      search: 'CON-0158',
    });

    expect(result.meta.totalItems).toBe(0);
    expect(qb.orderBy).toHaveBeenCalledWith('audit.createdAt', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('audit.id', 'DESC');
    expect(qb.andWhere).toHaveBeenCalledWith('audit.createdAt >= :fromDate', expect.any(Object));
    expect(qb.andWhere).toHaveBeenCalledWith('audit.createdAt <= :toDate', expect.any(Object));
    expect(qb.andWhere).toHaveBeenCalledWith('audit.module = :module', { module: 'PAYMENTS' });
    expect(qb.andWhere).toHaveBeenCalledWith('audit.status = :status', { status: 'SUCCESS' });
  });

  it('aggregates summary KPIs and module counts cleanly', async () => {
    const summaryQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({
        totalEvents: 40,
        loginSuccessCount: 12,
        loginFailedCount: 2,
        failedOperationsCount: 3,
        uniqueActorsCount: 6,
      }),
    };
    const moduleQb = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([{ module: 'PAYMENTS', count: 18 }]),
    };

    const createQueryBuilder = jest
      .fn()
      .mockReturnValueOnce(summaryQb)
      .mockReturnValueOnce(moduleQb);

    const auditRepo = { createQueryBuilder } as unknown as Repository<AuditLog>;
    const userRepo = { find: jest.fn() } as unknown as Repository<User>;
    const service = new AuditLogsQueryService(auditRepo, userRepo);

    const summary = await service.getSummary({ from: '2026-12-01', to: '2026-12-15' });
    expect(summary).toEqual({
      totalEvents: 40,
      loginSuccessCount: 12,
      loginFailedCount: 2,
      failedOperationsCount: 3,
      uniqueActorsCount: 6,
      byModule: [{ module: 'PAYMENTS', count: 18 }],
    });
  });

  it('throws EntityNotFoundException when audit log id does not exist', async () => {
    const auditRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    } as unknown as Repository<AuditLog>;
    const userRepo = { find: jest.fn() } as unknown as Repository<User>;
    const service = new AuditLogsQueryService(auditRepo, userRepo);

    await expect(service.findOne('missing-id')).rejects.toThrow(EntityNotFoundException);
  });
});
