import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  InactiveComparison,
  PaymentBreakdown,
  StatisticsResponse,
  StatisticsSummary,
} from '../interfaces/response.interface';
import {
  VerificationKpiRaw,
  InvoiceSummaryRaw,
  AffiliatesSummaryRaw,
  MonthlyTrendRaw,
} from '../interfaces/raw-query.interface';

@Injectable()
export class StatisticsService {
  constructor(private readonly datasource: DataSource) {}

  private round2(value: number): number {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  private getContractStatusFilter(includeInactive: boolean): string {
    return includeInactive ? `'ACTIVE', 'SUSPENDED', 'INACTIVE'` : `'ACTIVE', 'SUSPENDED'`;
  }

  /**
   * GET /statistics?year=2026&month=5&advisorUuid=<uuid>
   *
   * Ejecuta las tres consultas en paralelo y mapea los resultados
   * a las interfaces del dashboard.
   *
   * @param advisorUuid – opcional; si se omite, incluye todos los asesores.
   * @param includeInactive – opcional; si es true, incluye contratos INACTIVE y devuelve desglose comparativo.
   */
  async getStatistics(
    billingMonth: string,
    advisorUuid?: string,
    includeInactive = false,
  ): Promise<StatisticsResponse> {
    const [kpiRaw, summaryRaw, affRaw] = await Promise.all([
      this.queryVerificationKpi(billingMonth, advisorUuid, includeInactive),
      this.queryInvoiceSummary(billingMonth, advisorUuid, includeInactive),
      this.queryAffiliatesAndSubscriptions(billingMonth, advisorUuid, includeInactive),
    ]);

    const summary = this.buildSummary(kpiRaw, summaryRaw, affRaw);
    const breakdown = this.buildBreakdown(kpiRaw, summaryRaw);

    if (includeInactive) {
      const comparison = this.buildComparison(kpiRaw, summaryRaw, affRaw, summary);
      return { summary, breakdown, comparison };
    }

    return { summary, breakdown };
  }

  /* ──────────────────────────────────────────────────────────────────────
     Query 1 — KPI de verificación para el mes de facturación indicado.
     Incluye amount_bs de payments para calcular el monto en bolívares.
     ────────────────────────────────────────────────────────────────────── */
  private async queryVerificationKpi(
    billingMonth: string,
    advisorUuid?: string,
    includeInactive = false,
  ): Promise<VerificationKpiRaw> {
    const params: unknown[] = [billingMonth];
    const advisorFilter = advisorUuid ? `AND c.advisor_id = $${params.push(advisorUuid)}` : '';
    const statusList = this.getContractStatusFilter(includeInactive);
    const inactiveSelect = includeInactive
      ? `,
        COALESCE(SUM(CASE WHEN processing_qty = 0 AND completed_qty > 0 AND contract_status = 'INACTIVE' THEN paid_amount ELSE 0 END), 0) AS inactive_monto_verificado,
        COALESCE(SUM(CASE WHEN processing_qty > 0 AND contract_status = 'INACTIVE' THEN paid_amount ELSE 0 END), 0) AS inactive_monto_sin_verificar`
      : '';

    const sql = `
      WITH EstadoFacturas AS (
        SELECT
          i.id                                                          AS invoice_id,
          c.status                                                      AS contract_status,
          i.paid_amount,
          SUM(p.amount_bs)                                             AS paid_amount_bs,
          SUM(CASE WHEN p.status = 'PROCESSING' THEN 1 ELSE 0 END)    AS processing_qty,
          SUM(CASE WHEN p.status = 'COMPLETED'  THEN 1 ELSE 0 END)    AS completed_qty
        FROM contracts c
        INNER JOIN invoices i ON i.contract_id = c.id
        INNER JOIN payments p ON p.invoice_id  = i.id
        WHERE i.status        = 'PAID'
          AND i.billing_month = $1
          AND c.status        IN (${statusList})
          AND c.deleted_at    IS NULL
          AND i.deleted_at    IS NULL
          AND p.deleted_at    IS NULL
          ${advisorFilter}
        GROUP BY i.id, c.status, i.paid_amount
      )
      SELECT
        SUM(CASE WHEN processing_qty = 0 AND completed_qty > 0 THEN 1            ELSE 0 END) AS facturas_verificadas,
        COALESCE(SUM(CASE WHEN processing_qty = 0 AND completed_qty > 0 THEN paid_amount    ELSE 0 END), 0) AS monto_verificado,
        COALESCE(SUM(CASE WHEN processing_qty = 0 AND completed_qty > 0 THEN paid_amount_bs ELSE 0 END), 0) AS monto_verificado_bs,
        SUM(CASE WHEN processing_qty > 0 THEN 1            ELSE 0 END)                       AS facturas_pendientes_verificar,
        COALESCE(SUM(CASE WHEN processing_qty > 0 THEN paid_amount    ELSE 0 END), 0)        AS monto_sin_verificar,
        COALESCE(SUM(CASE WHEN processing_qty > 0 THEN paid_amount_bs ELSE 0 END), 0)        AS monto_sin_verificar_bs${inactiveSelect}
      FROM EstadoFacturas;
    `;
    const rows = await this.datasource.query<VerificationKpiRaw[]>(sql, params);
    return (
      rows[0] ?? {
        facturas_verificadas: '0',
        monto_verificado: '0',
        monto_verificado_bs: '0',
        facturas_pendientes_verificar: '0',
        monto_sin_verificar: '0',
        monto_sin_verificar_bs: '0',
        ...(includeInactive
          ? {
              inactive_monto_verificado: '0',
              inactive_monto_sin_verificar: '0',
            }
          : {}),
      }
    );
  }

  /* ──────────────────────────────────────────────────────────────────────
     Query 2 — Resumen global del estado de facturas (contratos activos o con inactivos).
     ────────────────────────────────────────────────────────────────────── */
  private async queryInvoiceSummary(
    billingMonth: string,
    advisorUuid?: string,
    includeInactive = false,
  ): Promise<InvoiceSummaryRaw> {
    const params: unknown[] = [billingMonth];
    const advisorFilter = advisorUuid ? `AND c.advisor_id = $${params.push(advisorUuid)}` : '';
    const statusList = this.getContractStatusFilter(includeInactive);
    const inactiveSelect = includeInactive
      ? `,
        COUNT(*)                                                                                   AS total_invoices_count,
        COALESCE(SUM(CASE WHEN c.status = 'INACTIVE' THEN 1 ELSE 0 END), 0)                       AS inactive_invoices_count,
        COALESCE(SUM(CASE WHEN c.status = 'INACTIVE' THEN i.total_amount ELSE 0 END), 0)          AS inactive_grand_total_amount,
        COALESCE(SUM(CASE WHEN c.status = 'INACTIVE' THEN i.retention_amount ELSE 0 END), 0)      AS inactive_total_retention,
        COALESCE(SUM(CASE WHEN c.status = 'INACTIVE' AND i.status IN ('PAID', 'PARTIAL') THEN i.paid_amount ELSE 0 END), 0) AS inactive_total_collected`
      : '';

    const sql = `
      SELECT
        SUM(CASE WHEN i.status = 'PAID'    THEN 1              ELSE 0 END) AS invoices_paid,
        SUM(CASE WHEN i.status = 'PAID'    THEN i.paid_amount  ELSE 0 END) AS total_paid,
        SUM(CASE WHEN i.status = 'PARTIAL' AND NOT EXISTS (
          SELECT 1 FROM payments p 
          WHERE p.invoice_id = i.id 
            AND p.status = 'REJECTED' 
            AND p.deleted_at IS NULL
        ) THEN 1 ELSE 0 END) AS invoices_partial,
        SUM(CASE WHEN i.status = 'PARTIAL' THEN i.paid_amount  ELSE 0 END) AS total_partial,
        SUM(CASE WHEN i.status = 'PARTIAL' THEN i.total_amount ELSE 0 END) AS total_partial_to_paid,
        SUM(CASE WHEN i.status = 'PENDING' AND NOT EXISTS (
          SELECT 1 FROM payments p 
          WHERE p.invoice_id = i.id 
            AND p.status = 'REJECTED' 
            AND p.deleted_at IS NULL
        ) THEN 1 ELSE 0 END) AS invoices_pending,
        SUM(CASE WHEN i.status = 'PENDING' THEN i.total_amount ELSE 0 END) AS total_pending,
        COALESCE(SUM(i.total_amount), 0)                                    AS grand_total_amount,
        COALESCE(SUM(i.base_amount), 0)                                     AS total_base_amount,
        COALESCE(SUM(i.retention_amount), 0)                                AS total_retention,
        COALESCE(SUM(CASE WHEN i.status IN ('PAID', 'PARTIAL') THEN i.paid_amount ELSE 0 END), 0) AS total_collected${inactiveSelect}
      FROM invoices i
      INNER JOIN contracts c ON c.id = i.contract_id
      WHERE c.status      IN (${statusList})
        AND c.deleted_at  IS NULL
        AND i.deleted_at  IS NULL
        AND i.billing_month = $1
        ${advisorFilter};
    `;
    const rows = await this.datasource.query<InvoiceSummaryRaw[]>(sql, params);
    return (
      rows[0] ?? {
        invoices_paid: '0',
        total_paid: '0',
        invoices_partial: '0',
        total_partial: '0',
        total_partial_to_paid: '0',
        invoices_pending: '0',
        total_pending: '0',
        grand_total_amount: '0',
        total_base_amount: '0',
        total_retention: '0',
        total_collected: '0',
        ...(includeInactive
          ? {
              total_invoices_count: '0',
              inactive_invoices_count: '0',
              inactive_grand_total_amount: '0',
              inactive_total_retention: '0',
              inactive_total_collected: '0',
            }
          : {}),
      }
    );
  }

  /* ──────────────────────────────────────────────────────────────────────
     Query 3 — Tendencia mensual (últimos 12 billing_month)
     ────────────────────────────────────────────────────────────────────── */
  private async queryMonthlyTrend(
    advisorUuid?: string,
    includeInactive = false,
  ): Promise<MonthlyTrendRaw[]> {
    const params: unknown[] = [];
    const advisorFilter = advisorUuid ? `AND c.advisor_id = $${params.push(advisorUuid)}` : '';
    const statusList = this.getContractStatusFilter(includeInactive);

    const sql = `
      SELECT
        i.billing_month                                                       AS month,
        SUM(CASE WHEN i.status = 'PAID'                  THEN 1 ELSE 0 END)  AS verified,
        SUM(CASE WHEN i.status IN ('PENDING', 'PARTIAL') THEN 1 ELSE 0 END)  AS pending
      FROM invoices i
      INNER JOIN contracts c ON c.id = i.contract_id
      WHERE c.status         IN (${statusList})
        AND i.billing_month IS NOT NULL
        AND i.deleted_at IS NULL
        AND c.deleted_at IS NULL
        ${advisorFilter}
      GROUP BY i.billing_month
      ORDER BY i.billing_month DESC
      LIMIT 12;
    `;

    return this.datasource.query<MonthlyTrendRaw[]>(sql, params);
  }

  /* ──────────────────────────────────────────────────────────────────────
     Query 4 — Total de afiliados y métricas de cuotas de suscripción
     ────────────────────────────────────────────────────────────────────── */
  private async queryAffiliatesAndSubscriptions(
    billingMonth: string,
    advisorUuid?: string,
    includeInactive = false,
  ): Promise<AffiliatesSummaryRaw> {
    const params: unknown[] = [billingMonth];
    const advisorFilter = advisorUuid ? `AND c.advisor_id = $${params.push(advisorUuid)}` : '';
    const statusList = this.getContractStatusFilter(includeInactive);
    const inactiveSelect = includeInactive
      ? `,
        COALESCE(SUM(CASE WHEN c.status = 'INACTIVE' AND il.category IN ('INCLUSION', 'MENSUALIDAD') THEN il.quantity ELSE 0 END), 0) AS inactive_total_affiliates`
      : '';

    const sql = `
      SELECT 
        COALESCE(SUM(CASE WHEN il.category IN ('INCLUSION', 'MENSUALIDAD') THEN il.quantity ELSE 0 END), 0) AS total_affiliates,
        COALESCE(SUM(CASE WHEN il.category = 'INCLUSION' THEN il.quantity ELSE 0 END), 0)                   AS inclusion_count,
        COALESCE(SUM(CASE WHEN il.category = 'INCLUSION' THEN il.amount * il.quantity ELSE 0 END), 0)       AS inclusion_amount,
        COALESCE(SUM(CASE WHEN il.category = 'SUSCRIPCION' THEN il.quantity ELSE 0 END), 0)                 AS subscription_count,
        COALESCE(SUM(CASE WHEN il.category = 'SUSCRIPCION' THEN il.amount * il.quantity ELSE 0 END), 0)     AS subscription_amount${inactiveSelect}
      FROM invoice_lines il
      INNER JOIN invoices i ON i.id = il.invoice_id
      INNER JOIN contracts c ON c.id = i.contract_id
      WHERE i.billing_month = $1
        AND c.status IN (${statusList})
        AND c.deleted_at IS NULL
        AND i.deleted_at IS NULL
        AND il.deleted_at IS NULL
        ${advisorFilter};
    `;
    const rows = await this.datasource.query<AffiliatesSummaryRaw[]>(sql, params);
    return (
      rows[0] ?? {
        total_affiliates: 0,
        inclusion_count: 0,
        inclusion_amount: 0,
        subscription_count: 0,
        subscription_amount: 0,
        ...(includeInactive ? { inactive_total_affiliates: 0 } : {}),
      }
    );
  }

  /* ──────────────────────────────────────────────────────────────────────
     Mappers — convierten raw rows a las interfaces del dashboard
     ────────────────────────────────────────────────────────────────────── */

  private buildSummary(
    kpi: VerificationKpiRaw,
    inv: InvoiceSummaryRaw,
    aff: AffiliatesSummaryRaw,
  ): StatisticsSummary {
    const totalRetention = Number(inv.total_retention);
    const totalInvoice = Number(inv.grand_total_amount);
    const totalCollected = Number(inv.total_collected);
    const netDue = Math.max(0, totalInvoice - totalRetention);
    const realPending = Math.max(0, netDue - totalCollected);

    return {
      totalPaymentsVerified: Number(kpi.facturas_verificadas),
      totalPaymentsUnverified: Number(kpi.facturas_pendientes_verificar),
      totalPaymentsPartial: Number(inv.invoices_partial),
      totalPaymentsPending: Number(inv.invoices_pending),
      totalAmountVerifiedUsd: Number(kpi.monto_verificado),
      totalAmountUnverifiedUsd: Number(kpi.monto_sin_verificar),
      totalPendingUsd: realPending,
      totalToPayUsd: realPending,
      totalInvoiceAmount: totalInvoice,
      totalBaseAmount: Number(inv.total_base_amount),
      totalRetentionAmount: totalRetention,
      totalCollected,
      totalAffiliates: Number(aff.total_affiliates),
      inclusionCount: Number(aff.inclusion_count),
      inclusionAmount: Number(aff.inclusion_amount),
      subscriptionFeesCount: Number(aff.subscription_count),
      subscriptionFeesAmount: Number(aff.subscription_amount),
    };
  }

  private buildBreakdown(kpi: VerificationKpiRaw, inv: InvoiceSummaryRaw): PaymentBreakdown[] {
    return [
      {
        status: 'verified',
        count: Number(kpi.facturas_verificadas),
        amountUsd: Number(kpi.monto_verificado),
        amountBs: Number(kpi.monto_verificado_bs),
      },
      {
        status: 'unverified',
        count: Number(kpi.facturas_pendientes_verificar),
        amountUsd: Number(kpi.monto_sin_verificar),
        amountBs: Number(kpi.monto_sin_verificar_bs),
      },
      {
        status: 'partial',
        count: Number(inv.invoices_partial),
        amountUsd: Number(inv.total_partial),
        amountBs: 0, // facturas PARTIAL: sin columna Bs en invoices
      },
      {
        status: 'pending',
        count: Number(inv.invoices_pending),
        amountUsd: Number(inv.total_pending),
        amountBs: 0, // facturas sin pago aún → no hay amount_bs registrado
      },
    ];
  }

  private buildComparison(
    kpi: VerificationKpiRaw,
    inv: InvoiceSummaryRaw,
    aff: AffiliatesSummaryRaw,
    summary: StatisticsSummary,
  ): InactiveComparison {
    const totalInvoicesCount = Number(inv.total_invoices_count ?? 0);
    const inactiveInvoicesCount = Number(inv.inactive_invoices_count ?? 0);

    const inactiveTotalInvoice = this.round2(Number(inv.inactive_grand_total_amount ?? 0));
    const inactiveTotalRetention = this.round2(Number(inv.inactive_total_retention ?? 0));
    const inactiveTotalCollected = this.round2(Number(inv.inactive_total_collected ?? 0));
    const inactiveNetDue = Math.max(0, this.round2(inactiveTotalInvoice - inactiveTotalRetention));
    const inactivePendingUsd = Math.max(0, this.round2(inactiveNetDue - inactiveTotalCollected));
    const inactiveVerifiedUsd = this.round2(Number(kpi.inactive_monto_verificado ?? 0));
    const inactiveUnverifiedUsd = this.round2(Number(kpi.inactive_monto_sin_verificar ?? 0));
    const inactiveAffiliates = Number(aff.inactive_total_affiliates ?? 0);

    const combinedTotalInvoice = this.round2(summary.totalInvoiceAmount);
    const combinedTotalRetention = this.round2(summary.totalRetentionAmount);
    const combinedTotalCollected = this.round2(summary.totalCollected);
    const combinedVerifiedUsd = this.round2(summary.totalAmountVerifiedUsd);
    const combinedUnverifiedUsd = this.round2(summary.totalAmountUnverifiedUsd);
    const combinedPendingUsd = this.round2(summary.totalPendingUsd);
    const combinedAffiliates = Number(summary.totalAffiliates);

    const activeTotalInvoice = this.round2(combinedTotalInvoice - inactiveTotalInvoice);
    const activeTotalRetention = this.round2(combinedTotalRetention - inactiveTotalRetention);
    const activeTotalCollected = this.round2(combinedTotalCollected - inactiveTotalCollected);
    const activePendingUsd = this.round2(combinedPendingUsd - inactivePendingUsd);
    const activeVerifiedUsd = this.round2(combinedVerifiedUsd - inactiveVerifiedUsd);
    const activeUnverifiedUsd = this.round2(combinedUnverifiedUsd - inactiveUnverifiedUsd);
    const activeAffiliates = combinedAffiliates - inactiveAffiliates;

    return {
      active: {
        invoicesCount: Math.max(0, totalInvoicesCount - inactiveInvoicesCount),
        totalInvoiceAmount: Math.max(0, activeTotalInvoice),
        totalCollected: Math.max(0, activeTotalCollected),
        totalPendingUsd: Math.max(0, activePendingUsd),
        totalRetentionAmount: Math.max(0, activeTotalRetention),
        totalAmountVerifiedUsd: Math.max(0, activeVerifiedUsd),
        totalAmountUnverifiedUsd: Math.max(0, activeUnverifiedUsd),
        totalAffiliates: Math.max(0, activeAffiliates),
      },
      inactive: {
        invoicesCount: inactiveInvoicesCount,
        totalInvoiceAmount: inactiveTotalInvoice,
        totalCollected: inactiveTotalCollected,
        totalPendingUsd: inactivePendingUsd,
        totalRetentionAmount: inactiveTotalRetention,
        totalAmountVerifiedUsd: inactiveVerifiedUsd,
        totalAmountUnverifiedUsd: inactiveUnverifiedUsd,
        totalAffiliates: inactiveAffiliates,
      },
      combined: {
        invoicesCount: totalInvoicesCount,
        totalInvoiceAmount: combinedTotalInvoice,
        totalCollected: combinedTotalCollected,
        totalPendingUsd: combinedPendingUsd,
        totalRetentionAmount: combinedTotalRetention,
        totalAmountVerifiedUsd: combinedVerifiedUsd,
        totalAmountUnverifiedUsd: combinedUnverifiedUsd,
        totalAffiliates: combinedAffiliates,
      },
    };
  }
}
