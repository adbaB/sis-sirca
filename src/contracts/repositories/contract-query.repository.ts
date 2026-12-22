import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';
import { FindContractDto } from '../dto/find-contract.dto';
import { FindRenewalsDto, RenewalPhase } from '../dto/find-renewals.dto';
import { Contract } from '../entities/contract.entity';
import { ContractStage } from '../enums/contract-stage.enum';
import { RenewalsResult } from '../interfaces/renewals-result.interface';

@Injectable()
export class ContractQueryRepository {
  constructor(
    @InjectRepository(Contract)
    private readonly contractsRepository: Repository<Contract>,
  ) {}

  /**
   * Executes a paginated query with dynamic filters, searches, advisor criteria,
   * stage classification, and billing month joins.
   */
  async findAllPaginated(query: FindContractDto): Promise<PaginatedResult<Contract>> {
    const qb = this.contractsRepository.createQueryBuilder('contract');
    const targetBillingMonth = this.buildTargetBillingMonth(query);

    this.applyRelations(qb);
    this.applySearchFilter(qb, query.search);
    this.applySpecificFilters(qb, query);
    this.applyAdvisorFilter(qb, query.advisorId);

    if (query.stage || targetBillingMonth) {
      this.applyInvoiceJoins(qb, targetBillingMonth);
      this.applyStageFilter(qb, query.stage, targetBillingMonth);
    }

    if (query.stage) {
      const allowedStatuses = query.includeInactive
        ? "('ACTIVE', 'SUSPENDED', 'INACTIVE')"
        : "('ACTIVE', 'SUSPENDED')";
      qb.andWhere(`contract.status IN ${allowedStatuses}`);
    } else if (query.status) {
      qb.andWhere('contract.status = :status', { status: query.status });
    }

    qb.orderBy('contract.code', 'ASC');

    return paginateQueryBuilder(qb, query);
  }

  /**
   * Builds and executes the query to fetch contracts with their related
   * persons, invoices, and payments for pipeline dashboard calculations.
   */
  async findContractsForPipeline(
    advisorId?: string,
    targetBillingMonth?: string,
    includeInactive = false,
  ): Promise<Contract[]> {
    const qb = this.contractsRepository.createQueryBuilder('contract');

    qb.leftJoinAndSelect('contract.contractPersons', 'contractPersons').leftJoinAndSelect(
      'contractPersons.person',
      'person',
    );

    if (!includeInactive) {
      qb.andWhere("contract.status IN ('ACTIVE', 'SUSPENDED')");
    } else if (targetBillingMonth) {
      qb.andWhere(
        `(contract.status IN ('ACTIVE', 'SUSPENDED') OR (contract.status = 'INACTIVE' AND EXISTS (
          SELECT 1 FROM invoices inv_m
          WHERE inv_m.contract_id = contract.id
            AND inv_m.billing_month = :targetBillingMonth
            AND inv_m.deleted_at IS NULL
        )))`,
        { targetBillingMonth },
      );
    } else {
      qb.andWhere("contract.status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')");
    }

    if (advisorId) {
      qb.andWhere('contract.advisor_id = :advisorId', { advisorId });
    }

    if (targetBillingMonth) {
      qb.leftJoinAndSelect(
        'contract.invoices',
        'invoices',
        'invoices.billingMonth = :targetBillingMonth',
        { targetBillingMonth },
      )
        .leftJoinAndSelect('invoices.payments', 'payments')
        .leftJoinAndSelect('invoices.lines', 'lines');
    } else {
      qb.leftJoinAndSelect('contract.invoices', 'invoices')
        .leftJoinAndSelect('invoices.payments', 'payments')
        .leftJoinAndSelect('invoices.lines', 'lines');
    }

    return qb.getMany();
  }

  /**
   * Helper: Builds YYYY-MM billing month string when month and year are present.
   */
  buildTargetBillingMonth(query: {
    month?: string | number;
    year?: string | number;
  }): string | undefined {
    if (query.month && query.year) {
      return `${query.year}-${String(query.month).padStart(2, '0')}`;
    }
    return undefined;
  }

  /**
   * Helper: Joins relations needed for contract listings.
   */
  private applyRelations(qb: SelectQueryBuilder<Contract>): void {
    qb.leftJoinAndSelect('contract.contractPersons', 'contractPersons')
      .leftJoinAndSelect('contractPersons.person', 'person')
      .leftJoinAndSelect('contractPersons.plan', 'contractPersonPlan')
      .leftJoinAndSelect('person.plan', 'plan')
      .leftJoinAndSelect('contract.advisor', 'advisor')
      .leftJoinAndSelect('contract.portfolio', 'portfolio');
  }

  /**
   * Helper: Adds ILIKE search clause for code, legacy code, or associated person.
   */
  private applySearchFilter(qb: SelectQueryBuilder<Contract>, search?: string): void {
    if (!search) return;
    qb.andWhere(
      "(contract.code ILIKE :search OR contract.legacy_code ILIKE :search OR person.name ILIKE :search OR person.identity_card ILIKE :search OR CONCAT(person.type_identity_card, '-', person.identity_card) ILIKE :search OR CONCAT(person.type_identity_card, person.identity_card) ILIKE :search)",
      { search: `%${search}%` },
    );
  }

  /**
   * Helper: Applies specific field filters when provided in query.
   */
  private applySpecificFilters(qb: SelectQueryBuilder<Contract>, query: FindContractDto): void {
    if (query.code) {
      qb.andWhere('contract.code ILIKE :codeFilter', { codeFilter: `%${query.code}%` });
    }
    if (query.legacyCode) {
      qb.andWhere('contract.legacy_code ILIKE :legacyCodeFilter', {
        legacyCodeFilter: `%${query.legacyCode}%`,
      });
    }
    if (query.identityCard) {
      qb.andWhere(
        "(person.identity_card ILIKE :idCardFilter OR CONCAT(person.type_identity_card, '-', person.identity_card) ILIKE :idCardFilter OR CONCAT(person.type_identity_card, person.identity_card) ILIKE :idCardFilter)",
        { idCardFilter: `%${query.identityCard}%` },
      );
    }
    if (query.beneficiaryName) {
      qb.andWhere('person.name ILIKE :beneficiaryNameFilter', {
        beneficiaryNameFilter: `%${query.beneficiaryName}%`,
      });
    }
  }

  /**
   * Helper: Filters contracts by advisor ID.
   */
  private applyAdvisorFilter(qb: SelectQueryBuilder<Contract>, advisorId?: string): void {
    if (!advisorId) return;
    qb.andWhere('contract.advisor_id = :advisorId', { advisorId });
  }

  /**
   * Helper: Joins invoices and payments, constraining by target billing month if specified.
   */
  private applyInvoiceJoins(qb: SelectQueryBuilder<Contract>, targetBillingMonth?: string): void {
    if (targetBillingMonth) {
      qb.setParameter('targetBillingMonth', targetBillingMonth);
      qb.leftJoinAndSelect(
        'contract.invoices',
        'invoices',
        'invoices.billingMonth = :targetBillingMonth',
      ).leftJoinAndSelect('invoices.payments', 'payments');
    } else {
      qb.leftJoinAndSelect('contract.invoices', 'invoices').leftJoinAndSelect(
        'invoices.payments',
        'payments',
      );
    }
  }

  /**
   * Helper: Dispatches to stage filter strategy.
   */
  private applyStageFilter(
    qb: SelectQueryBuilder<Contract>,
    stage?: string,
    targetBillingMonth?: string,
  ): void {
    if (!stage) return;

    const stageHandlers: Record<string, (qb: SelectQueryBuilder<Contract>, bmc: string) => void> = {
      [ContractStage.REJECTED]: (qb, bmc) => this.applyRejectedFilter(qb, bmc),
      [ContractStage.PARTIAL]: (qb, bmc) => this.applyPartialFilter(qb, bmc),
      [ContractStage.PAID]: (qb, bmc) => this.applyPaidFilter(qb, bmc),
      [ContractStage.PENDING]: (qb, bmc) => this.applyPendingFilter(qb, bmc),
    };

    const handler = stageHandlers[stage];
    if (handler) {
      const billingMonthClause = targetBillingMonth
        ? 'AND inv.billing_month = :targetBillingMonth'
        : '';
      handler(qb, billingMonthClause);
    }
  }

  private applyRejectedFilter(qb: SelectQueryBuilder<Contract>, billingMonthClause: string): void {
    qb.andWhere(
      `EXISTS (
        SELECT 1 FROM invoices inv
        LEFT JOIN payments p ON p.invoice_id = inv.id
        WHERE inv.contract_id = contract.id
          ${billingMonthClause}
          AND inv.status IN ('PENDING', 'PARTIAL')
          AND p.status = 'REJECTED'
      )`,
    );
  }

  private applyPartialFilter(qb: SelectQueryBuilder<Contract>, billingMonthClause: string): void {
    qb.andWhere(
      `EXISTS (
        SELECT 1 FROM invoices inv
        WHERE inv.contract_id = contract.id
          ${billingMonthClause}
          AND inv.status = 'PARTIAL'
      ) AND NOT EXISTS (
        SELECT 1 FROM invoices inv
        LEFT JOIN payments p ON p.invoice_id = inv.id
        WHERE inv.contract_id = contract.id
          ${billingMonthClause}
          AND inv.status IN ('PENDING', 'PARTIAL')
          AND p.status = 'REJECTED'
      )`,
    );
  }

  private applyPaidFilter(qb: SelectQueryBuilder<Contract>, billingMonthClause: string): void {
    if (billingMonthClause) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM invoices inv
          WHERE inv.contract_id = contract.id
            ${billingMonthClause}
            AND inv.status IN ('PAID', 'CANCELLED')
        )`,
      );
    } else {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM invoices inv
          WHERE inv.contract_id = contract.id
        ) AND NOT EXISTS (
          SELECT 1 FROM invoices inv
          WHERE inv.contract_id = contract.id
            AND inv.status NOT IN ('PAID', 'CANCELLED')
        )`,
      );
    }
  }

  private applyPendingFilter(qb: SelectQueryBuilder<Contract>, billingMonthClause: string): void {
    if (billingMonthClause) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM invoices inv
          WHERE inv.contract_id = contract.id
            ${billingMonthClause}
            AND inv.status = 'PENDING'
        ) AND NOT EXISTS (
          SELECT 1 FROM invoices inv
          LEFT JOIN payments p ON p.invoice_id = inv.id
          WHERE inv.contract_id = contract.id
            ${billingMonthClause}
            AND inv.status IN ('PENDING', 'PARTIAL')
            AND p.status = 'REJECTED'
        )`,
      );
    } else {
      qb.andWhere(
        `NOT EXISTS (
          SELECT 1 FROM invoices inv
          LEFT JOIN payments p ON p.invoice_id = inv.id
          WHERE inv.contract_id = contract.id
            AND inv.status IN ('PENDING', 'PARTIAL')
            AND p.status = 'REJECTED'
        ) AND NOT EXISTS (
          SELECT 1 FROM invoices inv
          WHERE inv.contract_id = contract.id
            AND inv.status = 'PARTIAL'
        ) AND (
          NOT EXISTS (SELECT 1 FROM invoices inv WHERE inv.contract_id = contract.id)
          OR EXISTS (
            SELECT 1 FROM invoices inv
            WHERE inv.contract_id = contract.id
              AND inv.status NOT IN ('PAID', 'CANCELLED')
          )
        )`,
      );
    }
  }

  /**
   * Executes a paginated query for contracts in renewal phases ("expiring_soon" and "pending_renewal")
   * with realtime counters for each phase.
   */
  async findRenewalsPaginated(
    dto: FindRenewalsDto,
    defaultAdvisorId?: string,
  ): Promise<RenewalsResult> {
    const effectiveAdvisorId = dto.advisorId || defaultAdvisorId;
    const effectiveExpSql = `COALESCE(contract.expiration_date, (DATE_TRUNC('month', contract.affiliation_date + INTERVAL '1 year') - INTERVAL '1 day')::date)`;

    // 1. Calculate count totals for both renewal phases
    const countQb = this.contractsRepository
      .createQueryBuilder('contract')
      .leftJoin('contract.contractPersons', 'countCp')
      .leftJoin('countCp.person', 'countPerson')
      .where("contract.status IN ('ACTIVE', 'SUSPENDED')");

    if (effectiveAdvisorId) {
      countQb.andWhere('contract.advisor_id = :advisorId', { advisorId: effectiveAdvisorId });
    }

    if (dto.search) {
      countQb.andWhere(
        "(contract.code ILIKE :search OR contract.legacy_code ILIKE :search OR countPerson.name ILIKE :search OR countPerson.identity_card ILIKE :search OR CONCAT(countPerson.type_identity_card, '-', countPerson.identity_card) ILIKE :search OR CONCAT(countPerson.type_identity_card, countPerson.identity_card) ILIKE :search)",
        { search: `%${dto.search}%` },
      );
    }

    countQb.select([
      `COUNT(DISTINCT CASE WHEN ${effectiveExpSql} >= CURRENT_DATE AND ${effectiveExpSql} <= (CURRENT_DATE + INTERVAL '30 days') THEN contract.id END) as "expiringSoon"`,
      `COUNT(DISTINCT CASE WHEN ${effectiveExpSql} < CURRENT_DATE THEN contract.id END) as "pendingRenewal"`,
    ]);

    const rawCounts = await countQb.getRawOne();
    const expiringSoon = parseInt(rawCounts?.expiringSoon || '0', 10);
    const pendingRenewal = parseInt(rawCounts?.pendingRenewal || '0', 10);

    // 2. Fetch paginated contract list with relations
    const qb = this.contractsRepository.createQueryBuilder('contract');
    this.applyRelations(qb);
    qb.where("contract.status IN ('ACTIVE', 'SUSPENDED')");

    if (effectiveAdvisorId) {
      qb.andWhere('contract.advisor_id = :advisorId', { advisorId: effectiveAdvisorId });
    }

    this.applySearchFilter(qb, dto.search);

    qb.addSelect(effectiveExpSql, 'effective_expiration');

    if (dto.phase === RenewalPhase.EXPIRING_SOON) {
      qb.andWhere(
        `${effectiveExpSql} >= CURRENT_DATE AND ${effectiveExpSql} <= (CURRENT_DATE + INTERVAL '30 days')`,
      );
      qb.orderBy('effective_expiration', 'ASC');
      qb.addOrderBy('contract.affiliationDate', 'ASC');
    } else if (dto.phase === RenewalPhase.PENDING_RENEWAL) {
      qb.andWhere(`${effectiveExpSql} < CURRENT_DATE`);
      qb.orderBy('effective_expiration', 'DESC');
      qb.addOrderBy('contract.affiliationDate', 'DESC');
    } else {
      qb.andWhere(`${effectiveExpSql} <= (CURRENT_DATE + INTERVAL '30 days')`);
      qb.orderBy('effective_expiration', 'ASC');
      qb.addOrderBy('contract.affiliationDate', 'ASC');
    }

    const paginated = await paginateQueryBuilder(qb, dto);

    return {
      data: paginated.data,
      counts: {
        expiringSoon,
        pendingRenewal,
      },
      meta: paginated.meta,
    };
  }
}
