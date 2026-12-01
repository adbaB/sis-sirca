import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { EventualityMovement } from '../../eventualities/entities/eventuality-movement.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import { PdfService } from '../../pdf/services/pdf.service';
import { EventualityStatementQueryDto } from '../dto/eventuality-statement-query.dto';
import {
  buildDetailedStatementExcel,
  buildGeneralStatementExcel,
} from '../helpers/eventuality-statement-excel.helper';
import {
  buildDetailedPdfPayload,
  buildGeneralPdfPayload,
  mapEventualityEntityToInput,
  mapMovementEntityToInput,
  mapPeriodEntityToInput,
  ValidatedStatementScope,
  validateStatementScope,
} from '../helpers/eventuality-statement-mapper.helper';
import {
  buildDetailedStatementBlocks,
  buildGeneralStatementRows,
  DetailedEventualityInput,
  DetailedStatementResult,
  GeneralStatementResult,
  StatementPeriodInput,
} from '../helpers/eventuality-statement.helper';
import { getGeneratedAtTimestamp, loadLogoBase64 } from '../report-utils';

@Injectable()
export class EventualityAccountStatementService {
  private readonly logger = new Logger(EventualityAccountStatementService.name);

  constructor(
    @InjectRepository(ContractCoveragePeriod)
    private readonly periodRepo: Repository<ContractCoveragePeriod>,
    @InjectRepository(Eventuality)
    private readonly eventualityRepo: Repository<Eventuality>,
    @InjectRepository(EventualityMovement)
    private readonly movementRepo: Repository<EventualityMovement>,
    private readonly pdfService: PdfService,
  ) {}

  private async fetchPeriods(
    query: EventualityStatementQueryDto,
    scope: ValidatedStatementScope,
  ): Promise<StatementPeriodInput[]> {
    const qb = this.periodRepo
      .createQueryBuilder('ccp')
      .leftJoinAndSelect('ccp.contract', 'contract')
      .leftJoinAndSelect('contract.portfolio', 'portfolio')
      .leftJoinAndSelect('ccp.contractPerson', 'cp')
      .leftJoinAndSelect('cp.person', 'person')
      .leftJoinAndSelect('cp.plan', 'plan')
      .where('ccp.deletedAt IS NULL')
      .andWhere('contract.deletedAt IS NULL')
      .andWhere('cp.deletedAt IS NULL');

    if (query.contractId)
      qb.andWhere('ccp.contractId = :contractId', { contractId: query.contractId });
    if (query.contractPersonId) {
      qb.andWhere('ccp.contractPersonId = :contractPersonId', {
        contractPersonId: query.contractPersonId,
      });
    }
    if (query.personId) qb.andWhere('cp.person = :personId', { personId: query.personId });
    if (query.portfolioId)
      qb.andWhere('contract.portfolio = :portfolioId', { portfolioId: query.portfolioId });
    if (
      !query.contractId &&
      !query.contractPersonId &&
      !query.personId &&
      scope.startDate &&
      scope.endDate
    ) {
      qb.andWhere('ccp.startDate <= :endDate AND ccp.expirationDate >= :startDate', {
        startDate: scope.startDate,
        endDate: scope.endDate,
      });
    }

    const entities = await qb
      .orderBy('contract.code', 'ASC')
      .addOrderBy('person.name', 'ASC')
      .addOrderBy('ccp.periodNumber', 'ASC')
      .getMany();

    return entities.map(mapPeriodEntityToInput);
  }

  private async fetchEventualities(
    periodIds: readonly string[],
    options?: { startOfDay?: Date; endOfDay?: Date; eventualityType?: EventualityType },
  ): Promise<DetailedEventualityInput[]> {
    if (periodIds.length === 0) return [];
    const qb = this.eventualityRepo
      .createQueryBuilder('evt')
      .leftJoinAndSelect('evt.doctor', 'doctor')
      .where('evt.coveragePeriodId IN (:...periodIds)', { periodIds })
      .andWhere('evt.deletedAt IS NULL')
      .andWhere('evt.status NOT IN (:...excluded)', {
        excluded: [EventualityStatus.CANCELLED, EventualityStatus.REJECTED],
      });

    if (options?.eventualityType) {
      qb.andWhere('evt.type = :eventualityType', { eventualityType: options.eventualityType });
    }
    if (options?.startOfDay && options?.endOfDay) {
      qb.andWhere('evt.createdAt >= :startOfDay AND evt.createdAt <= :endOfDay', {
        startOfDay: options.startOfDay,
        endOfDay: options.endOfDay,
      });
    }

    const list = await qb.orderBy('evt.createdAt', 'ASC').addOrderBy('evt.id', 'ASC').getMany();
    return list.map(mapEventualityEntityToInput);
  }

  async buildGeneralData(
    query: EventualityStatementQueryDto,
  ): Promise<{ filtersSummary: string; generatedAt: string; statement: GeneralStatementResult }> {
    const scope = validateStatementScope(query);
    const periods = await this.fetchPeriods(query, scope);
    const eventualities = await this.fetchEventualities(
      periods.map((p) => p.id),
      {
        startOfDay: scope.startOfDay,
        endOfDay: scope.endOfDay,
        eventualityType: query.eventualityType,
      },
    );
    this.logger.log(
      `General statement built: periods=${periods.length}, eventualities=${eventualities.length}, contractId=${query.contractId ?? 'none'}`,
    );
    return {
      filtersSummary: scope.filtersSummary,
      generatedAt: getGeneratedAtTimestamp(),
      statement: buildGeneralStatementRows(periods, eventualities),
    };
  }

  async buildDetailedData(
    query: EventualityStatementQueryDto,
  ): Promise<{ filtersSummary: string; generatedAt: string; statement: DetailedStatementResult }> {
    const scope = validateStatementScope(query);
    const periods = await this.fetchPeriods(query, scope);
    const periodIds = periods.map((p) => p.id);
    const eventualities = await this.fetchEventualities(periodIds);
    const movEntities =
      periodIds.length > 0
        ? await this.movementRepo.find({
            where: { coveragePeriodId: In(periodIds) },
            order: { createdAt: 'ASC', id: 'ASC' },
          })
        : [];
    const movements = movEntities.map(mapMovementEntityToInput);

    this.logger.log(
      `Detailed statement built: periods=${periods.length}, movements=${movements.length}, contractId=${query.contractId ?? 'none'}`,
    );
    return {
      filtersSummary: scope.filtersSummary,
      generatedAt: getGeneratedAtTimestamp(),
      statement: buildDetailedStatementBlocks(periods, eventualities, movements, {
        startDate: scope.startDate,
        endDate: scope.endDate,
        eventualityType: query.eventualityType,
      }),
    };
  }

  async generateGeneralExcel(query: EventualityStatementQueryDto): Promise<Buffer> {
    return buildGeneralStatementExcel(await this.buildGeneralData(query));
  }

  async generateGeneralPdf(query: EventualityStatementQueryDto): Promise<Buffer> {
    const data = await this.buildGeneralData(query);
    const logo = await loadLogoBase64(this.logger);
    const payload = buildGeneralPdfPayload(data.statement);
    return this.pdfService.generatePdf(
      'eventuality-statement-general',
      {
        filtersSummary: data.filtersSummary,
        generatedAt: data.generatedAt,
        ...payload,
        logo,
      },
      { landscape: true },
    );
  }

  async generateDetailedExcel(query: EventualityStatementQueryDto): Promise<Buffer> {
    return buildDetailedStatementExcel(await this.buildDetailedData(query));
  }

  async generateDetailedPdf(query: EventualityStatementQueryDto): Promise<Buffer> {
    const data = await this.buildDetailedData(query);
    const logo = await loadLogoBase64(this.logger);
    const payload = buildDetailedPdfPayload(data.statement);
    return this.pdfService.generatePdf(
      'eventuality-statement-detailed',
      {
        filtersSummary: data.filtersSummary,
        generatedAt: data.generatedAt,
        ...payload,
        logo,
      },
      { landscape: true },
    );
  }
}
