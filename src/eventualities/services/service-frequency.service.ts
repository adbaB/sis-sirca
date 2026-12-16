import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { getContextUser, resolveQueryRunner } from '../../common/context/request-context';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { PlanService, PlanServiceLimitType } from '../../plans/entities/plan-service.entity';
import { User } from '../../users/entities/user.entity';
import { EventualityType } from '../entities/eventuality.entity';
import {
  evaluateServiceFrequencyLimit,
  isEventualityTypeSubjectToFrequencyLimit,
  type ServiceFrequencyEvaluation,
  validateServiceFrequencyOverride,
} from '../helpers/service-frequency-limit.helper';
import { countServiceUsage } from '../helpers/service-usage-counter.helper';

export interface AssertFrequencyLimitParams {
  readonly em?: EntityManager;
  readonly contractPerson: ContractPerson;
  readonly coveragePeriodId: string;
  readonly eventualityType: EventualityType;
  readonly medicalServiceIds: readonly string[];
  readonly overrideFrequencyLimit?: boolean;
  readonly frequencyOverrideReason?: string;
}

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
      const usedCount = await countServiceUsage(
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
        medicalServiceId: ps.medicalServiceId,
      });

      if (!evaluation.allowed && 'reason' in evaluation) {
        overrideNote = await this.handleLimitExceeded(em, evaluation, params);
      }
    }

    return { overrideNote };
  }

  private async handleLimitExceeded(
    em: EntityManager,
    evaluation: Extract<ServiceFrequencyEvaluation, { allowed: false }>,
    params: AssertFrequencyLimitParams,
  ): Promise<string> {
    if (!params.overrideFrequencyLimit) {
      throw new InvalidDomainOperationException(
        evaluation.reason,
        ErrorCode.SERVICE_FREQUENCY_LIMIT_EXCEEDED,
        {
          medicalServiceId: evaluation.medicalServiceId,
          usedCount: evaluation.usedCount,
          limitQuantity: evaluation.limitQuantity,
          limitType: evaluation.limitType,
        },
      );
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
