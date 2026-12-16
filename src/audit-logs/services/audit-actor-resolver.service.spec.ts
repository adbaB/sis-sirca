import type { Repository } from 'typeorm';
import type { User } from '../../users/entities/user.entity';
import { AuditActorResolverService } from './audit-actor-resolver.service';

describe('AuditActorResolverService', () => {
  it('returns ANONYMOUS actor when userId is absent', async () => {
    const repo = { findOne: jest.fn() } as unknown as Repository<User>;
    const service = new AuditActorResolverService(repo);

    const actor = await service.resolveUserActor(null, 'User@Sirca.com ');
    expect(actor).toEqual({
      actorType: 'ANONYMOUS',
      actorUserId: null,
      actorEmail: 'user@sirca.com',
      actorDisplayName: 'user@sirca.com',
      actorRole: null,
    });
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('resolves doctor display name and caches user lookups', async () => {
    const findOne = jest.fn().mockResolvedValue({
      id: 'u-1',
      email: 'cruiz@sirca.com',
      role: { name: 'medico' },
      doctor: { firstName: 'Carlos', lastName: 'Ruiz' },
      advisor: null,
    });
    const repo = { findOne } as unknown as Repository<User>;
    const service = new AuditActorResolverService(repo);

    const first = await service.resolveUserActor('u-1');
    const second = await service.resolveUserActor('u-1');

    expect(first).toEqual({
      actorType: 'USER',
      actorUserId: 'u-1',
      actorEmail: 'cruiz@sirca.com',
      actorDisplayName: 'Dr. Carlos Ruiz',
      actorRole: 'medico',
    });
    expect(second).toEqual(first);
    expect(findOne).toHaveBeenCalledTimes(1);
  });

  it('resolves advisor name when doctor profile is absent', async () => {
    const findOne = jest.fn().mockResolvedValue({
      id: 'u-2',
      email: 'mgomez@sirca.com',
      role: { name: 'asesor' },
      doctor: null,
      advisor: { name: 'María Gómez' },
    });
    const repo = { findOne } as unknown as Repository<User>;
    const service = new AuditActorResolverService(repo);

    const actor = await service.resolveUserActor('u-2');
    expect(actor.actorDisplayName).toBe('María Gómez');
    expect(actor.actorRole).toBe('asesor');
  });
});
