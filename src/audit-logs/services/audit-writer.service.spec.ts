import type { DataSource } from 'typeorm';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import type { AuditActorResolverService } from './audit-actor-resolver.service';
import { AuditWriterService } from './audit-writer.service';

describe('AuditWriterService', () => {
  it('persists sanitized HTTP audit entries using DataSource QueryBuilder', async () => {
    const execute = jest.fn().mockResolvedValue(undefined);
    const values = jest.fn().mockReturnValue({ execute });
    const into = jest.fn().mockReturnValue({ values });
    const insert = jest.fn().mockReturnValue({ into });
    const dataSource = {
      createQueryBuilder: jest.fn().mockReturnValue({ insert }),
    } as unknown as DataSource;

    const actorResolver = {
      resolveUserActor: jest.fn().mockResolvedValue({
        actorType: 'USER',
        actorUserId: 'u-1',
        actorEmail: 'ana@sirca.com',
        actorDisplayName: 'ana',
        actorRole: 'cobranza',
      }),
    } as unknown as AuditActorResolverService;

    const writer = new AuditWriterService(dataSource, actorResolver);

    await writer.persistHttpAudit({
      definition: {
        module: AUDIT_MODULES.PAYMENTS,
        action: 'PAYMENT_APPROVE',
        label: 'Aprobó pago',
        entityType: 'Payment',
        entityIdParam: 'id',
      },
      userId: 'u-1',
      status: 'SUCCESS',
      httpMethod: 'PATCH',
      httpPath: '/billing/payments/p-1/approve',
      httpStatus: 200,
      durationMs: 42,
      ipAddress: '190.74.1.1',
      userAgent: 'Chrome',
      requestId: 'req-1',
      params: { id: 'p-1' },
      requestBody: { password: 'hidden', reference: '984512' },
      responseBody: { id: 'p-1', reference: '984512', amount: 50 },
    });

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        actorEmail: 'ana@sirca.com',
        module: 'PAYMENTS',
        action: 'PAYMENT_APPROVE',
        entityId: 'p-1',
        entityCode: 'Ref. 984512',
        summary: 'Aprobó pago (Ref. 984512) por $50.00',
        metadata: { reference: '984512' },
      }),
    );
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('never throws when DataSource insert fails', async () => {
    const dataSource = {
      createQueryBuilder: jest.fn().mockImplementation(() => {
        throw new Error('DB unavailable');
      }),
    } as unknown as DataSource;

    const actorResolver = {
      resolveUserActor: jest.fn(),
    } as unknown as AuditActorResolverService;

    const writer = new AuditWriterService(dataSource, actorResolver);

    await expect(
      writer.recordSystemEvent({
        actorType: 'SYSTEM',
        module: AUDIT_MODULES.CONTRACTS,
        action: 'CONTRACT_CRON_SUSPEND',
        actionLabel: 'Suspensión automática',
        summary: 'Cron suspendió 2 contratos',
      }),
    ).resolves.toBeUndefined();
  });
});
