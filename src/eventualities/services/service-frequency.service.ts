import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { getContextUser, resolveQueryRunner } from '../../common/context/request-context';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { PlanService, PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { User } from '../../users/entities/user.entity';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { ExtractionStatus } from '../entities/eventuality-extraction-detail.entity';
import {
  evaluateServiceFrequencyLimit,
  isEventualityTypeSubjectToFrequencyLimit,
  resolveFrequencyPeriodWindow,
  validateServiceFrequencyOverride,
} from '../helpers/service-frequency-limit.helper';

export interface AssertFrequencyLimitParams {
  readonly em?: EntityManager;
  readonly contractPerson: ContractPerson;
  readonly coveragePeriodId: string;
  readonly eventualityType: EventualityType;
  readonly medicalServiceIds: readonly string[];
  readonly overrideFrequencyLimit?: boolean;
  readonly frequencyOverrideReason?: string;
}

const AMBULATORY_TYPES = [EventualityType.APS, EventualityType.CONSULTATION, EventualityType.STUDY];
const EXCLUDED_STATUSES = [EventualityStatus.CANCELLED, EventualityStatus.REJECTED];

@Injectable()
export class ServiceFrequencyService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Valida los límites de frecuencia (`MONTHLY` / `ANNUAL`) para eventualidades ambulatorias.
   * Exime estrictamente EMERGENCY y HOSPITALIZATION.
   */
  async assertWithinFrequencyLimit(
    params: AssertFrequencyLimitParams,
  ): Promise<{ readonly overrideNote: string | null }> {
    const { eventualityType, contractPerson, coveragePeriodId, medicalServiceIds } = params;
    if (!isEventualityTypeSubjectToFrequencyLimit(eventualityType)) {
      return { overrideNote: null };
    }

    const uniqueIds = Array.from(new Set(medicalServiceIds.filter(Boolean)));
    const effectivePlan = contractPerson.plan ?? contractPerson.person?.plan;
    if (uniqueIds.length === 0 || !effectivePlan?.id) {
      return { overrideNote: null };
    }

    const em = params.em ?? resolveQueryRunner(undefined, this.dataSource).manager;
    const planServices = await em.getRepository(PlanService).find({
      where: { planId: effectivePlan.id, medicalServiceId: In(uniqueIds) },
      relations: { medicalService: true },
    });

    let overrideNote: string | null = null;
    for (const ps of planServices) {
      if (ps.limitType === PlanServiceLimitType.UNLIMITED || ps.limitQuantity === null) {
        continue;
      }
      const usedCount = await this.countServiceUsage(
        em,
        contractPerson.id,
        coveragePeriodId,
        ps.medicalServiceId,
        ps.limitType,
      );
      const evaluation = evaluateServiceFrequencyLimit({
        eventualityType,
        limitType: ps.limitType,
        limitQuantity: ps.limitQuantity,
        usedCount,
        serviceName: ps.medicalService?.name,
      });

      if (!evaluation.allowed && 'reason' in evaluation) {
        overrideNote = await this.handleLimitExceeded(em, evaluation.reason, params);
      }
    }

    return { overrideNote };
  }

  private async countServiceUsage(
    em: EntityManager,
    contractPersonId: string,
    coveragePeriodId: string,
    medicalServiceId: string,
    limitType: PlanServiceLimitType,
  ): Promise<number> {
    const evtRepo = em.getRepository(Eventuality);
    if (typeof evtRepo.createQueryBuilder !== 'function') {
      return 0;
    }

    const qb = evtRepo
      .createQueryBuilder('e')
      .where('e.contractPersonId = :contractPersonId', { contractPersonId })
      .andWhere('e.type IN (:...types)', { types: AMBULATORY_TYPES })
      .andWhere('e.status NOT IN (:...excludedStatuses)', { excludedStatuses: EXCLUDED_STATUSES })
      .andWhere(
        `(e.medicalServiceId = :srvId OR EXISTS (
          SELECT 1 FROM eventuality_extraction_details eed
          WHERE eed.eventuality_id = e.id
            AND eed.medical_service_id = :srvId
            AND eed.status != :removedStatus
        ))`,
        { srvId: medicalServiceId, removedStatus: ExtractionStatus.REMOVED },
      );

    if (limitType === PlanServiceLimitType.MONTHLY) {
      const window = resolveFrequencyPeriodWindow(PlanServiceLimitType.MONTHLY);
      if (window) {
        qb.andWhere('e.createdAt BETWEEN :start AND :end', {
          start: window.start,
          end: window.end,
        });
      }
    } else if (limitType === PlanServiceLimitType.ANNUAL) {
      qb.andWhere('e.coveragePeriodId = :coveragePeriodId', { coveragePeriodId });
    }

    return qb.getCount();
  }

  private async handleLimitExceeded(
    em: EntityManager,
    limitReason: string,
    params: AssertFrequencyLimitParams,
  ): Promise<string> {
    if (!params.overrideFrequencyLimit) {
      throw new InvalidDomainOperationException(limitReason);
    }

    const ctxUser = getContextUser();
    let userPermissions: string[] = [];
    if (ctxUser?.userId) {
      const user = await em.getRepository(User).findOne({
        where: { id: ctxUser.userId },
        relations: { role: { permissions: true } },
      });
      userPermissions = user?.role?.permissions?.map((p) => p.name) ?? [];
    }

    const override = validateServiceFrequencyOverride({
      userPermissions,
      overrideFrequencyLimit: params.overrideFrequencyLimit,
      frequencyOverrideReason: params.frequencyOverrideReason,
    });

    if (!override.authorized && 'isPermissionError' in override) {
      if (override.isPermissionError) {
        throw new UnauthorizedDomainException(override.reason);
      }
      throw new InvalidDomainOperationException(override.reason);
    }

    return override.authorized ? override.note : '';
  }
}
