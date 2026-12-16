import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { ResolvedAuditActor } from '../interfaces/audit-log.interface';

interface CachedActorEntry {
  readonly actor: ResolvedAuditActor;
  readonly expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

@Injectable()
export class AuditActorResolverService {
  private readonly logger = new Logger(AuditActorResolverService.name);
  private readonly cache = new Map<string, CachedActorEntry>();

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * Resuelve el snapshot legible de quien realizó la acción con caché en memoria (TTL 5 min).
   */
  async resolveUserActor(
    userId?: string | null,
    fallbackEmail?: string | null,
  ): Promise<ResolvedAuditActor> {
    if (!userId) {
      const normalizedEmail = fallbackEmail?.trim().toLowerCase() || null;
      return {
        actorType: 'ANONYMOUS',
        actorUserId: null,
        actorEmail: normalizedEmail,
        actorDisplayName: normalizedEmail ?? 'Anónimo',
        actorRole: null,
      };
    }

    const now = Date.now();
    const cached = this.cache.get(userId);
    if (cached && cached.expiresAt > now) {
      return cached.actor;
    }

    try {
      const user = await this.userRepository.findOne({
        where: { id: userId },
        relations: { role: true, doctor: true, advisor: true },
      });

      if (!user) {
        return {
          actorType: 'USER',
          actorUserId: userId,
          actorEmail: fallbackEmail ?? null,
          actorDisplayName: fallbackEmail ?? userId,
          actorRole: null,
        };
      }

      const actor: ResolvedAuditActor = {
        actorType: 'USER',
        actorUserId: user.id,
        actorEmail: user.email,
        actorDisplayName: this.formatDisplayName(user),
        actorRole: user.role?.name ?? null,
      };

      this.storeInCache(user.id, actor, now);
      return actor;
    } catch (error: unknown) {
      this.logger.warn(
        `No se pudo resolver el actor ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        actorType: 'USER',
        actorUserId: userId,
        actorEmail: fallbackEmail ?? null,
        actorDisplayName: fallbackEmail ?? 'Usuario',
        actorRole: null,
      };
    }
  }

  private formatDisplayName(user: User): string {
    if (user.doctor) {
      const fullName = `${user.doctor.firstName ?? ''} ${user.doctor.lastName ?? ''}`.trim();
      if (fullName) return `Dr. ${fullName}`;
    }
    if (user.advisor?.name?.trim()) {
      return user.advisor.name.trim();
    }
    return user.email.split('@')[0] || user.email;
  }

  private storeInCache(userId: string, actor: ResolvedAuditActor, now: number): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(userId, { actor, expiresAt: now + CACHE_TTL_MS });
  }
}
