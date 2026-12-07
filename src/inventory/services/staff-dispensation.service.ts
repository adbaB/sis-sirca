import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { EntityManager, Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { User } from '../../users/entities/user.entity';
import { FindStaffDispensationsDto } from '../dto/find-staff-dispensations.dto';
import { StaffDispensationRecord } from '../entities/staff-dispensation-record.entity';
import {
  isInternalStaffContract,
  type RecordStaffDispensationInput,
  type ResolvedStaffDispensationTarget,
  resolveAuthorizerDisplayName,
  validateStaffDispensationMetadata,
} from '../helpers/staff-dispensation.helper';

export type { RecordStaffDispensationInput, ResolvedStaffDispensationTarget };

@Injectable()
export class StaffDispensationService {
  private readonly logger = new Logger(StaffDispensationService.name);

  constructor(
    @InjectRepository(StaffDispensationRecord)
    private readonly recordRepo: Repository<StaffDispensationRecord>,
  ) {}

  async resolveTargetIfInternalStaff(
    em: EntityManager,
    params: { readonly contractPersonId?: string; readonly eventualityId?: string },
  ): Promise<ResolvedStaffDispensationTarget | null> {
    if (params.eventualityId) {
      const ev = await em.getRepository(Eventuality).findOne({
        where: { id: params.eventualityId },
        relations: { contractPerson: { contract: true } },
      });
      if (ev) {
        return isInternalStaffContract(ev.contractPerson?.contract)
          ? {
              contractId: ev.contractPerson.contract.id,
              contractPersonId: ev.contractPersonId,
              eventualityId: ev.id,
            }
          : null;
      }
    }
    if (params.contractPersonId) {
      const cp = await em.getRepository(ContractPerson).findOne({
        where: { id: params.contractPersonId },
        relations: { contract: true },
      });
      if (cp && isInternalStaffContract(cp.contract)) {
        return {
          contractId: cp.contract.id,
          contractPersonId: cp.id,
          eventualityId: params.eventualityId ?? null,
        };
      }
    }
    return null;
  }

  async recordDispensation(
    em: EntityManager,
    input: RecordStaffDispensationInput,
  ): Promise<StaffDispensationRecord> {
    const validated = validateStaffDispensationMetadata(input.metadata);
    const authorizer = await em
      .getRepository(User)
      .findOne({ where: { id: validated.authorizerUserId } });
    if (!authorizer) throw new EntityNotFoundException('User', validated.authorizerUserId);
    if (!authorizer.isActive) {
      throw new InvalidDomainOperationException(
        'El usuario autorizador seleccionado se encuentra inactivo.',
      );
    }

    const repo = em.getRepository(StaffDispensationRecord);
    const saved = await repo.save(
      repo.create({
        contractId: input.contractId,
        contractPersonId: input.contractPersonId,
        eventualityId: input.eventualityId ?? null,
        inventoryMovementId: input.inventoryMovementId ?? null,
        clinicalReason: validated.clinicalReason,
        staffDepartment: validated.staffDepartment,
        staffRole: validated.staffRole,
        authorizerUserId: authorizer.id,
        authorizerName: resolveAuthorizerDisplayName(authorizer),
        authorizedAt: new Date(),
        createdByUserId: input.createdByUserId,
      }),
    );

    this.logger.log(
      `Dispensación interna registrada recordId=${saved.id} contractId=${input.contractId} contractPersonId=${input.contractPersonId}`,
    );
    return saved;
  }

  async findPaginated(
    query: FindStaffDispensationsDto,
  ): Promise<PaginatedResult<StaffDispensationRecord>> {
    const qb = this.recordRepo
      .createQueryBuilder('record')
      .leftJoinAndSelect('record.contract', 'contract')
      .leftJoinAndSelect('record.contractPerson', 'contractPerson')
      .leftJoinAndSelect('contractPerson.person', 'person')
      .leftJoinAndSelect('record.eventuality', 'eventuality')
      .leftJoinAndSelect('record.inventoryMovement', 'inventoryMovement')
      .leftJoinAndSelect('record.authorizerUser', 'authorizerUser')
      .leftJoinAndSelect('record.createdByUser', 'createdByUser');

    if (query.contractId)
      qb.andWhere('record.contractId = :contractId', { contractId: query.contractId });
    if (query.contractPersonId)
      qb.andWhere('record.contractPersonId = :contractPersonId', {
        contractPersonId: query.contractPersonId,
      });
    if (query.eventualityId)
      qb.andWhere('record.eventualityId = :eventualityId', { eventualityId: query.eventualityId });
    if (query.staffDepartment)
      qb.andWhere('record.staffDepartment ILIKE :staffDepartment', {
        staffDepartment: `%${query.staffDepartment}%`,
      });
    if (query.dateFrom) {
      const dateFrom = DateTime.fromISO(query.dateFrom, { zone: CARACAS_ZONE })
        .startOf('day')
        .toJSDate();
      qb.andWhere('record.authorizedAt >= :dateFrom', { dateFrom });
    }
    if (query.dateTo) {
      const dateTo = DateTime.fromISO(query.dateTo, { zone: CARACAS_ZONE }).endOf('day').toJSDate();
      qb.andWhere('record.authorizedAt <= :dateTo', { dateTo });
    }

    qb.orderBy('record.createdAt', 'DESC');
    return paginateQueryBuilder(qb, query);
  }
}
