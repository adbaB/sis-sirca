import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import type { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';
import { User } from '../../users/entities/user.entity';
import { FindAuditLogsDto } from '../dto/find-audit-logs.dto';
import { GetAuditLogsSummaryDto } from '../dto/get-audit-logs-summary.dto';
import { AuditLog } from '../entities/audit-log.entity';

export interface AuditModuleCount {
  readonly module: string;
  readonly count: number;
}

export interface AuditLogsSummaryResult {
  readonly totalEvents: number;
  readonly loginSuccessCount: number;
  readonly loginFailedCount: number;
  readonly failedOperationsCount: number;
  readonly uniqueActorsCount: number;
  readonly byModule: AuditModuleCount[];
}

export interface AuditActorOption {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly roleName: string | null;
}

@Injectable()
export class AuditLogsQueryService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async findAll(dto: FindAuditLogsDto): Promise<PaginatedResult<AuditLog>> {
    const qb = this.auditLogRepository
      .createQueryBuilder('audit')
      .orderBy('audit.createdAt', 'DESC')
      .addOrderBy('audit.id', 'DESC');

    this.applyDateRange(qb, dto.from, dto.to);
    this.applyFilters(qb, dto);

    return paginateQueryBuilder(qb, {
      page: dto.page ?? 1,
      limit: dto.limit ?? 25,
    });
  }

  async getSummary(dto: GetAuditLogsSummaryDto): Promise<AuditLogsSummaryResult> {
    const summaryQb = this.auditLogRepository
      .createQueryBuilder('audit')
      .select('COUNT(*)::int', 'totalEvents')
      .addSelect(
        `COUNT(*) FILTER (WHERE audit.action = 'AUTH_LOGIN' AND audit.status = 'SUCCESS')::int`,
        'loginSuccessCount',
      )
      .addSelect(
        `COUNT(*) FILTER (WHERE audit.action = 'AUTH_LOGIN_FAILED')::int`,
        'loginFailedCount',
      )
      .addSelect(`COUNT(*) FILTER (WHERE audit.status = 'FAILURE')::int`, 'failedOperationsCount')
      .addSelect('COUNT(DISTINCT audit.actorUserId)::int', 'uniqueActorsCount');

    this.applyDateRange(summaryQb, dto.from, dto.to);

    const moduleQb = this.auditLogRepository
      .createQueryBuilder('audit')
      .select('audit.module', 'module')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('audit.module')
      .orderBy('count', 'DESC');

    this.applyDateRange(moduleQb, dto.from, dto.to);

    const [rawSummary, rawModules] = await Promise.all([
      summaryQb.getRawOne<Record<string, number | string | null>>(),
      moduleQb.getRawMany<{ module: string; count: number | string }>(),
    ]);

    return {
      totalEvents: Number(rawSummary?.totalEvents ?? 0),
      loginSuccessCount: Number(rawSummary?.loginSuccessCount ?? 0),
      loginFailedCount: Number(rawSummary?.loginFailedCount ?? 0),
      failedOperationsCount: Number(rawSummary?.failedOperationsCount ?? 0),
      uniqueActorsCount: Number(rawSummary?.uniqueActorsCount ?? 0),
      byModule: rawModules.map((row) => ({
        module: row.module,
        count: Number(row.count),
      })),
    };
  }

  async getActors(): Promise<AuditActorOption[]> {
    const users = await this.userRepository.find({
      relations: { role: true, doctor: true, advisor: true },
      order: { email: 'ASC' },
    });

    return users.map((user) => ({
      id: user.id,
      email: user.email,
      displayName: this.formatActorName(user),
      roleName: user.role?.name ?? null,
    }));
  }

  async findOne(id: string): Promise<AuditLog> {
    const entry = await this.auditLogRepository.findOne({ where: { id } });
    if (!entry) {
      throw new EntityNotFoundException('Registro de auditoría', id);
    }
    return entry;
  }

  private applyDateRange(qb: SelectQueryBuilder<AuditLog>, from?: string, to?: string): void {
    if (from) {
      const start = DateTime.fromISO(from, { zone: 'America/Caracas' }).startOf('day').toJSDate();
      qb.andWhere('audit.createdAt >= :fromDate', { fromDate: start });
    }
    if (to) {
      const end = DateTime.fromISO(to, { zone: 'America/Caracas' }).endOf('day').toJSDate();
      qb.andWhere('audit.createdAt <= :toDate', { toDate: end });
    }
  }

  private applyFilters(qb: SelectQueryBuilder<AuditLog>, dto: FindAuditLogsDto): void {
    if (dto.module) qb.andWhere('audit.module = :module', { module: dto.module });
    if (dto.action) qb.andWhere('audit.action = :action', { action: dto.action });
    if (dto.status) qb.andWhere('audit.status = :status', { status: dto.status });
    if (dto.actorType) qb.andWhere('audit.actorType = :actorType', { actorType: dto.actorType });
    if (dto.actorUserId)
      qb.andWhere('audit.actorUserId = :actorUserId', { actorUserId: dto.actorUserId });
    if (dto.entityType)
      qb.andWhere('audit.entityType = :entityType', { entityType: dto.entityType });
    if (dto.entityId) qb.andWhere('audit.entityId = :entityId', { entityId: dto.entityId });

    if (dto.search) {
      const term = `%${dto.search}%`;
      const exactLower = dto.search.toLowerCase();
      qb.andWhere(
        `(LOWER(audit.entityCode) = :exactLower
          OR audit.summary ILIKE :term
          OR audit.actionLabel ILIKE :term
          OR audit.actorEmail ILIKE :term
          OR audit.actorDisplayName ILIKE :term
          OR audit.entityCode ILIKE :term)`,
        { exactLower, term },
      );
    }
  }

  private formatActorName(user: User): string {
    if (user.doctor) {
      const fullName = `${user.doctor.firstName ?? ''} ${user.doctor.lastName ?? ''}`.trim();
      if (fullName) return `Dr. ${fullName}`;
    }
    if (user.advisor?.name?.trim()) {
      return user.advisor.name.trim();
    }
    return user.email.split('@')[0] || user.email;
  }
}
