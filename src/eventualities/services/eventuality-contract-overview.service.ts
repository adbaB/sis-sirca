import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { Contract } from '../../contracts/entities/contract.entity';
import { FindContractAffiliateEventualitiesDto } from '../dto/find-contract-affiliate-eventualities.dto';
import { Eventuality } from '../entities/eventuality.entity';
import {
  buildAffiliateOverviewItem,
  buildContractEventualitiesSummary,
  mapEventualityToAffiliateItem,
  RawAffiliateAggregateRow,
  RawPeriodCountRow,
} from '../helpers/contract-eventuality-overview-mapper.helper';
import {
  applyAffiliateEventualityFilters,
  buildActivePeriodCountQuery,
  buildAffiliateAggregateQuery,
} from '../helpers/contract-eventuality-query.helper';
import {
  ContractAffiliateEventualityItem,
  ContractAffiliateEventualityOverview,
  ContractEventualitiesOverviewResponse,
} from '../interfaces/contract-eventualities-overview.interface';

@Injectable()
export class EventualityContractOverviewService {
  private readonly logger = new Logger(EventualityContractOverviewService.name);

  constructor(
    @InjectRepository(Contract)
    private readonly contractRepo: Repository<Contract>,
    @InjectRepository(ContractPerson)
    private readonly contractPersonRepo: Repository<ContractPerson>,
    @InjectRepository(ContractCoveragePeriod)
    private readonly coveragePeriodRepo: Repository<ContractCoveragePeriod>,
    @InjectRepository(Eventuality)
    private readonly eventualityRepo: Repository<Eventuality>,
  ) {}

  async getContractOverview(contractId: string): Promise<ContractEventualitiesOverviewResponse> {
    const contract = await this.contractRepo.findOne({ where: { id: contractId } });
    if (!contract) {
      throw new EntityNotFoundException('Contrato', contractId);
    }

    const contractPersons = await this.contractPersonRepo.find({
      where: { contract: { id: contractId } },
      relations: { person: { plan: true }, plan: true },
      order: { createdAt: 'ASC' },
    });

    if (contractPersons.length === 0) {
      return {
        contract: {
          id: contract.id,
          code: contract.code,
          status: contract.status,
          contractType: contract.contractType,
        },
        summary: buildContractEventualitiesSummary([]),
        affiliates: [],
      };
    }

    const periods = await this.coveragePeriodRepo.find({
      where: { contractId },
      order: { periodNumber: 'DESC' },
    });

    const periodsByPerson = new Map<string, ContractCoveragePeriod[]>();
    for (const period of periods) {
      const list = periodsByPerson.get(period.contractPersonId) ?? [];
      list.push(period);
      periodsByPerson.set(period.contractPersonId, list);
    }

    const cpIds = contractPersons.map((cp) => cp.id);
    const activePeriodIds = periods.filter((p) => p.status === 'ACTIVE').map((p) => p.id);

    const [aggRows, periodCountRows] = await Promise.all([
      buildAffiliateAggregateQuery(
        this.eventualityRepo.createQueryBuilder('e'),
        cpIds,
      ).getRawMany<RawAffiliateAggregateRow>(),
      activePeriodIds.length > 0
        ? buildActivePeriodCountQuery(
            this.eventualityRepo.createQueryBuilder('e'),
            activePeriodIds,
          ).getRawMany<RawPeriodCountRow>()
        : Promise.resolve([]),
    ]);

    const aggMap = new Map(aggRows.map((row) => [row.contract_person_id, row]));
    const periodCountMap = new Map(
      periodCountRows.map((row) => [row.coverage_period_id, Number(row.total_valid) || 0]),
    );

    const affiliates: ContractAffiliateEventualityOverview[] = contractPersons
      .map((cp) =>
        buildAffiliateOverviewItem({
          cp,
          rawPeriods: periodsByPerson.get(cp.id) ?? [],
          agg: aggMap.get(cp.id),
          periodCountMap,
          contractStartDate: contract.startDate ?? contract.affiliationDate,
          contractExpirationDate: contract.expirationDate,
        }),
      )
      .sort((a, b) => {
        if (b.temperature.score !== a.temperature.score) {
          return b.temperature.score - a.temperature.score;
        }
        if (b.activePeriod.utilizationPct !== a.activePeriod.utilizationPct) {
          return b.activePeriod.utilizationPct - a.activePeriod.utilizationPct;
        }
        return a.name.localeCompare(b.name, 'es');
      });

    this.logger.log(
      `Contract eventuality overview built: contractId=${contractId}, affiliates=${affiliates.length}`,
    );

    return {
      contract: {
        id: contract.id,
        code: contract.code,
        status: contract.status,
        contractType: contract.contractType,
      },
      summary: buildContractEventualitiesSummary(affiliates),
      affiliates,
    };
  }

  async getAffiliateEventualities(
    contractId: string,
    contractPersonId: string,
    query: FindContractAffiliateEventualitiesDto,
  ): Promise<PaginatedResult<ContractAffiliateEventualityItem>> {
    const membership = await this.contractPersonRepo.findOne({
      where: { id: contractPersonId, contract: { id: contractId } },
    });
    if (!membership) {
      throw new EntityNotFoundException('Afiliado del contrato', contractPersonId);
    }

    const qb = applyAffiliateEventualityFilters(
      this.eventualityRepo.createQueryBuilder('e'),
      contractPersonId,
      query,
    );

    const paginated = await paginateQueryBuilder(qb, query);
    return {
      data: paginated.data.map(mapEventualityToAffiliateItem),
      meta: paginated.meta,
    };
  }
}
