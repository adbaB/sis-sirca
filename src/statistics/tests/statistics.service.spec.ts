import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataSource } from 'typeorm';
import { StatisticsService } from '../services/statistics.service';

describe('StatisticsService', () => {
  let service: StatisticsService;
  let dataSourceMock: { query: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    dataSourceMock = {
      query: vi.fn(),
    };
    service = new StatisticsService(dataSourceMock as unknown as DataSource);
  });

  it('calculates statistics correctly discounting retentions from pending balance', async () => {
    dataSourceMock.query
      // queryVerificationKpi
      .mockResolvedValueOnce([
        {
          facturas_verificadas: '10',
          monto_verificado: '500',
          monto_verificado_bs: '20000',
          facturas_pendientes_verificar: '2',
          monto_sin_verificar: '100',
          monto_sin_verificar_bs: '4000',
        },
      ])
      // queryInvoiceSummary
      .mockResolvedValueOnce([
        {
          invoices_paid: '10',
          total_paid: '500',
          invoices_partial: '2',
          total_partial: '100',
          total_partial_to_paid: '150',
          invoices_pending: '3',
          total_pending: '300',
          grand_total_amount: '1000',
          total_base_amount: '900',
          total_retention: '50',
          total_collected: '600',
        },
      ])
      // queryAffiliatesAndSubscriptions
      .mockResolvedValueOnce([
        {
          total_affiliates: '25',
          subscription_count: '4',
          subscription_amount: '20',
        },
      ]);

    const result = await service.getStatistics('2026-10');

    expect(result.summary.totalInvoiceAmount).toBe(1000);
    expect(result.summary.totalBaseAmount).toBe(900);
    expect(result.summary.totalRetentionAmount).toBe(50);
    expect(result.summary.totalCollected).toBe(600);
    // netDue = 1000 - 50 = 950. realPending = 950 - 600 = 350
    expect(result.summary.totalPendingUsd).toBe(350);
    expect(result.summary.totalToPayUsd).toBe(350);
    expect(result.summary.totalAffiliates).toBe(25);
    expect(result.summary.subscriptionFeesCount).toBe(4);
    expect(result.summary.subscriptionFeesAmount).toBe(20);

    expect(result.breakdown).toHaveLength(4);
    expect(result.breakdown[0].status).toBe('verified');
    expect(result.breakdown[0].count).toBe(10);
  });

  it('applies advisorUuid filter when provided', async () => {
    dataSourceMock.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const result = await service.getStatistics('2026-10', 'adv-uuid-123');

    expect(dataSourceMock.query).toHaveBeenCalledTimes(3);
    const calls = dataSourceMock.query.mock.calls;
    // Check that params include advisorUuid
    expect(calls[0][1]).toContain('adv-uuid-123');
    expect(calls[1][1]).toContain('adv-uuid-123');
    expect(calls[2][1]).toContain('adv-uuid-123');

    expect(result.summary.totalInvoiceAmount).toBe(0);
    expect(result.summary.totalRetentionAmount).toBe(0);
    expect(result.summary.totalPendingUsd).toBe(0);
    expect(result.comparison).toBeUndefined();
    for (const [sql] of calls) {
      expect(sql).toContain("IN ('ACTIVE', 'SUSPENDED')");
      expect(sql).not.toContain("'INACTIVE'");
    }
  });

  it('includes INACTIVE contracts and builds active vs inactive comparison when includeInactive is true', async () => {
    dataSourceMock.query
      // queryVerificationKpi
      .mockResolvedValueOnce([
        {
          facturas_verificadas: '12',
          monto_verificado: '600.15',
          monto_verificado_bs: '24000',
          facturas_pendientes_verificar: '3',
          monto_sin_verificar: '150.10',
          monto_sin_verificar_bs: '6000',
          inactive_monto_verificado: '100.15',
          inactive_monto_sin_verificar: '50.10',
        },
      ])
      // queryInvoiceSummary
      .mockResolvedValueOnce([
        {
          invoices_paid: '12',
          total_paid: '600.15',
          invoices_partial: '2',
          total_partial: '100',
          total_partial_to_paid: '150',
          invoices_pending: '4',
          total_pending: '400',
          grand_total_amount: '1300.30',
          total_base_amount: '1200',
          total_retention: '60.10',
          total_collected: '750.15',
          total_invoices_count: '18',
          inactive_invoices_count: '3',
          inactive_grand_total_amount: '300.30',
          inactive_total_retention: '10.10',
          inactive_total_collected: '150.15',
        },
      ])
      // queryAffiliatesAndSubscriptions
      .mockResolvedValueOnce([
        {
          total_affiliates: '30',
          inclusion_count: '2',
          inclusion_amount: '40',
          subscription_count: '4',
          subscription_amount: '20',
          inactive_total_affiliates: '5',
        },
      ]);

    const result = await service.getStatistics('2026-10', undefined, true);

    expect(dataSourceMock.query).toHaveBeenCalledTimes(3);
    for (const [sql] of dataSourceMock.query.mock.calls) {
      expect(sql).toContain("IN ('ACTIVE', 'SUSPENDED', 'INACTIVE')");
    }

    expect(result.comparison).toBeDefined();
    expect(result.comparison!.combined).toEqual({
      invoicesCount: 18,
      totalInvoiceAmount: 1300.3,
      totalCollected: 750.15,
      totalPendingUsd: 490.05,
      totalRetentionAmount: 60.1,
      totalAmountVerifiedUsd: 600.15,
      totalAmountUnverifiedUsd: 150.1,
      totalAffiliates: 30,
    });
    expect(result.comparison!.inactive).toEqual({
      invoicesCount: 3,
      totalInvoiceAmount: 300.3,
      totalCollected: 150.15,
      totalPendingUsd: 140.05,
      totalRetentionAmount: 10.1,
      totalAmountVerifiedUsd: 100.15,
      totalAmountUnverifiedUsd: 50.1,
      totalAffiliates: 5,
    });
    expect(result.comparison!.active).toEqual({
      invoicesCount: 15,
      totalInvoiceAmount: 1000,
      totalCollected: 600,
      totalPendingUsd: 350,
      totalRetentionAmount: 50,
      totalAmountVerifiedUsd: 500,
      totalAmountUnverifiedUsd: 100,
      totalAffiliates: 25,
    });
  });
});
