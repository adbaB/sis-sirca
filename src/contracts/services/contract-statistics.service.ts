import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Repository } from 'typeorm';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { AffiliationHistory } from '../entities/affiliation-history.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import {
  AffiliationStatsMode,
  AffiliationStatsResult,
} from '../interfaces/affiliation-stats.interface';
import {
  PipelineCounts,
  PipelineStatsResult,
  PipelineTotals,
} from '../interfaces/pipeline-stats.interface';
import { ContractQueryRepository } from '../repositories/contract-query.repository';

@Injectable()
export class ContractStatisticsService {
  constructor(
    private readonly contractQueryRepo: ContractQueryRepository,
    @InjectRepository(AffiliationHistory)
    private readonly affiliationHistoryRepository: Repository<AffiliationHistory>,
  ) {}

  private round2(value: number): number {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  private createEmptyTotals(): PipelineTotals {
    return {
      totalPipeline: 0,
      totalCollected: 0,
      totalPending: 0,
      totalRetention: 0,
      baseRecurring: 0,
      inclusionAmount: 0,
      inclusionCount: 0,
      subscriptionAmount: 0,
      subscriptionCount: 0,
    };
  }

  private createEmptyCounts(): PipelineCounts {
    return { pending: 0, rejected: 0, partial: 0, paid: 0 };
  }

  private roundTotals(totals: PipelineTotals): PipelineTotals {
    return {
      totalPipeline: this.round2(totals.totalPipeline),
      totalCollected: this.round2(totals.totalCollected),
      totalPending: this.round2(totals.totalPending),
      totalRetention: this.round2(totals.totalRetention ?? 0),
      baseRecurring: this.round2(totals.baseRecurring ?? 0),
      inclusionAmount: this.round2(totals.inclusionAmount ?? 0),
      inclusionCount: totals.inclusionCount ?? 0,
      subscriptionAmount: this.round2(totals.subscriptionAmount ?? 0),
      subscriptionCount: totals.subscriptionCount ?? 0,
    };
  }

  private mergeTotals(a: PipelineTotals, b: PipelineTotals): PipelineTotals {
    return this.roundTotals({
      totalPipeline: a.totalPipeline + b.totalPipeline,
      totalCollected: a.totalCollected + b.totalCollected,
      totalPending: a.totalPending + b.totalPending,
      totalRetention: (a.totalRetention ?? 0) + (b.totalRetention ?? 0),
      baseRecurring: (a.baseRecurring ?? 0) + (b.baseRecurring ?? 0),
      inclusionAmount: (a.inclusionAmount ?? 0) + (b.inclusionAmount ?? 0),
      inclusionCount: (a.inclusionCount ?? 0) + (b.inclusionCount ?? 0),
      subscriptionAmount: (a.subscriptionAmount ?? 0) + (b.subscriptionAmount ?? 0),
      subscriptionCount: (a.subscriptionCount ?? 0) + (b.subscriptionCount ?? 0),
    });
  }

  private mergeCounts(a: PipelineCounts, b: PipelineCounts): PipelineCounts {
    return {
      pending: a.pending + b.pending,
      rejected: a.rejected + b.rejected,
      partial: a.partial + b.partial,
      paid: a.paid + b.paid,
    };
  }

  /**
   * Calculates financial metrics and contract counts by stage for the dashboard pipeline.
   */
  async getPipelineStats(
    advisorId?: string,
    month?: string | number,
    year?: string | number,
    includeInactive = false,
  ): Promise<PipelineStatsResult> {
    const hasMonth = month !== undefined && month !== null && month !== '';
    const hasYear = year !== undefined && year !== null && year !== '';

    if ((hasMonth && !hasYear) || (!hasMonth && hasYear)) {
      throw new BadRequestException(
        'Los parámetros month y year deben proporcionarse juntos para filtrar por período.',
      );
    }

    if (hasMonth && hasYear) {
      const monthNum = Number(month);
      const yearNum = Number(year);
      if (isNaN(monthNum) || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
        throw new BadRequestException('El parámetro month debe ser un número entero entre 1 y 12.');
      }
      if (isNaN(yearNum) || !Number.isInteger(yearNum) || yearNum < 1900 || yearNum > 2100) {
        throw new BadRequestException(
          'El parámetro year debe ser un año válido entre 1900 y 2100.',
        );
      }
    }

    const targetBillingMonth = this.contractQueryRepo.buildTargetBillingMonth({ month, year });

    const contracts = await this.contractQueryRepo.findContractsForPipeline(
      advisorId,
      targetBillingMonth,
      includeInactive,
    );

    if (!includeInactive) {
      const totals = this.createEmptyTotals();
      const counts = this.createEmptyCounts();

      for (const contract of contracts) {
        if (targetBillingMonth) {
          this.classifyContractByMonth(contract, targetBillingMonth, totals, counts);
        } else {
          this.classifyContractCumulative(contract, totals, counts);
        }
      }

      return { stats: totals, counts };
    }

    const activeTotals = this.createEmptyTotals();
    const activeCounts = this.createEmptyCounts();
    let activeContractsCount = 0;

    const inactiveTotals = this.createEmptyTotals();
    const inactiveCounts = this.createEmptyCounts();
    let inactiveContractsCount = 0;

    for (const contract of contracts) {
      const isInactive = contract.status === ContractStatus.INACTIVE;
      const targetTotals = isInactive ? inactiveTotals : activeTotals;
      const targetCounts = isInactive ? inactiveCounts : activeCounts;

      if (targetBillingMonth) {
        const prevInvoices =
          contract.invoices?.filter((inv) => inv.billingMonth === targetBillingMonth) ?? [];
        if (prevInvoices.length === 0) continue;
        this.classifyContractByMonth(contract, targetBillingMonth, targetTotals, targetCounts);
      } else {
        if (isInactive && (!contract.invoices || contract.invoices.length === 0)) continue;
        this.classifyContractCumulative(contract, targetTotals, targetCounts);
      }

      if (isInactive) {
        inactiveContractsCount++;
      } else {
        activeContractsCount++;
      }
    }

    const roundedActiveTotals = this.roundTotals(activeTotals);
    const roundedInactiveTotals = this.roundTotals(inactiveTotals);

    return {
      stats: this.mergeTotals(roundedActiveTotals, roundedInactiveTotals),
      counts: this.mergeCounts(activeCounts, inactiveCounts),
      comparison: {
        active: {
          stats: roundedActiveTotals,
          counts: activeCounts,
          contractsCount: activeContractsCount,
        },
        inactive: {
          stats: roundedInactiveTotals,
          counts: inactiveCounts,
          contractsCount: inactiveContractsCount,
        },
      },
    };
  }

  /**
   * Calculates new affiliations, disaffiliations, and net revenue changes
   * either by calendar month or standard billing period (25 to 24).
   */
  async getAffiliationStats(
    month: number,
    year: number,
    mode: AffiliationStatsMode = 'billing',
  ): Promise<AffiliationStatsResult> {
    const monthDt = DateTime.fromObject({ year, month, day: 1 }, { zone: CARACAS_ZONE });
    let start: DateTime;
    let end: DateTime;

    if (mode === 'calendar') {
      start = monthDt.startOf('month');
      end = monthDt.endOf('month');
    } else {
      // Billing cycle mode: from day 25 of previous month to day 24 of target month
      start = monthDt.minus({ months: 1 }).set({ day: 25 }).startOf('day');
      end = monthDt.set({ day: 24 }).endOf('day');
    }

    const startDateStr = start.toFormat('yyyy-MM-dd HH:mm:ss');
    const endDateStr = end.toFormat('yyyy-MM-dd HH:mm:ss');

    const stats = await this.affiliationHistoryRepository
      .createQueryBuilder('h')
      .select([
        `SUM(CASE WHEN h.action = 'AFILIACION' THEN 1 ELSE 0 END) AS new_affiliations`,
        `SUM(CASE WHEN h.action = 'DESAFILIACION' THEN 1 ELSE 0 END) AS disaffiliations`,
        `SUM(CASE WHEN h.action = 'AFILIACION' THEN h.amount ELSE 0 END) AS revenue_gained`,
        `SUM(CASE WHEN h.action = 'DESAFILIACION' THEN h.amount ELSE 0 END) AS revenue_lost`,
      ])
      .where('h.action_date BETWEEN :startDateStr AND :endDateStr', { startDateStr, endDateStr })
      .andWhere('h.is_reverted = false')
      .getRawOne();

    const newAffiliations = Number(stats?.new_affiliations ?? 0);
    const disaffiliations = Number(stats?.disaffiliations ?? 0);
    const revenueGained = Number(stats?.revenue_gained ?? 0);
    const revenueLost = Number(stats?.revenue_lost ?? 0);

    return {
      mode,
      period: {
        startDate: start.toFormat('yyyy-MM-dd'),
        endDate: end.toFormat('yyyy-MM-dd'),
      },
      newAffiliations,
      disaffiliations,
      revenueGained,
      revenueLost,
      netChange: newAffiliations - disaffiliations,
      netRevenueChange: revenueGained - revenueLost,
    };
  }

  private classifyContractByMonth(
    contract: Contract,
    targetBillingMonth: string,
    totals: PipelineTotals,
    counts: PipelineCounts,
  ): void {
    const targetInvoices =
      contract.invoices?.filter((inv) => inv.billingMonth === targetBillingMonth) ?? [];
    if (targetInvoices.length === 0) return;

    for (const targetInvoice of targetInvoices) {
      totals.totalPipeline += Number(targetInvoice.totalAmount ?? targetInvoice.baseAmount ?? 0);
      if (totals.baseRecurring !== undefined) {
        totals.baseRecurring += Number(targetInvoice.baseAmount ?? targetInvoice.totalAmount ?? 0);
      }

      if (targetInvoice.lines && targetInvoice.lines.length > 0) {
        for (const line of targetInvoice.lines) {
          const lineTotal = Number(line.amount) * (line.quantity || 1);
          if (line.category === 'INCLUSION') {
            totals.inclusionAmount = (totals.inclusionAmount ?? 0) + lineTotal;
            totals.inclusionCount = (totals.inclusionCount ?? 0) + (line.quantity || 1);
          } else if (line.category === 'SUSCRIPCION') {
            totals.subscriptionAmount = (totals.subscriptionAmount ?? 0) + lineTotal;
            totals.subscriptionCount = (totals.subscriptionCount ?? 0) + (line.quantity || 1);
          }
        }
      }

      const hasRejection = targetInvoice.payments?.some((p) => p.status === 'REJECTED');
      if (
        hasRejection &&
        (targetInvoice.status === 'PENDING' || targetInvoice.status === 'PARTIAL')
      ) {
        counts.rejected++;
      } else if (targetInvoice.status === 'PARTIAL') {
        counts.partial++;
      } else if (targetInvoice.status === 'PAID' || targetInvoice.status === 'CANCELLED') {
        counts.paid++;
      } else {
        counts.pending++;
      }

      this.accumulateInvoiceStats(targetInvoice, totals);
    }
  }

  private classifyContractCumulative(
    contract: Contract,
    totals: PipelineTotals,
    counts: PipelineCounts,
  ): void {
    if (
      contract.status === ContractStatus.INACTIVE &&
      (!contract.invoices || contract.invoices.length === 0)
    ) {
      return;
    }

    totals.totalPipeline += Number(contract.monthlyAmount);

    const hasRejection = contract.invoices?.some(
      (inv) =>
        (inv.status === 'PENDING' || inv.status === 'PARTIAL') &&
        inv.payments?.some((p) => p.status === 'REJECTED'),
    );

    if (hasRejection) {
      counts.rejected++;
    } else {
      const hasPartial = contract.invoices?.some((inv) => inv.status === 'PARTIAL');
      if (hasPartial) {
        counts.partial++;
      } else {
        const allPaid =
          !!contract.invoices &&
          contract.invoices.length > 0 &&
          contract.invoices.every((inv) => inv.status === 'PAID' || inv.status === 'CANCELLED');
        counts[allPaid ? 'paid' : 'pending']++;
      }
    }

    contract.invoices?.forEach((inv) => this.accumulateInvoiceStats(inv, totals));
  }

  private accumulateInvoiceStats(
    inv: {
      status: string;
      totalAmount: number;
      paidAmount: number;
      baseAmount?: number;
      retentionAmount?: number;
    },
    totals: PipelineTotals,
  ): void {
    const retention = Number(inv.retentionAmount || 0);
    if (totals.totalRetention !== undefined) {
      totals.totalRetention += retention;
    }
    const amountDue = Math.max(0, Number(inv.totalAmount ?? inv.baseAmount) - retention);

    if (inv.status === 'PAID') {
      totals.totalCollected += Number(inv.paidAmount);
    } else if (inv.status === 'PARTIAL') {
      totals.totalCollected += Number(inv.paidAmount);
      totals.totalPending += Math.max(0, amountDue - Number(inv.paidAmount));
    } else if (inv.status === 'PENDING') {
      totals.totalPending += amountDue;
    }
  }
}
