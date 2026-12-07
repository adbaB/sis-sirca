import { DateTime } from 'luxon';
import { Invoice, InvoiceStatus } from '../../billing/invoices/entities/invoice.entity';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import {
  calculateEffectiveCutoffDay,
  evaluateQualifyingOverdueInvoices,
  formatSuspensionReason,
} from '../helpers/contract-suspension.helper';

describe('contract-suspension.helper', () => {
  const makeInvoice = (dueDate: Date | string): Invoice =>
    ({
      id: 'inv-1',
      status: InvoiceStatus.PENDING,
      dueDate,
      totalAmount: 100,
      paidAmount: 0,
      retentionAmount: 0,
    }) as unknown as Invoice;

  describe('calculateEffectiveCutoffDay', () => {
    it('returns default cutoff day (5) when cutoffDay is null or undefined', () => {
      expect(calculateEffectiveCutoffDay(null, 31)).toBe(5);
      expect(calculateEffectiveCutoffDay(undefined, 30)).toBe(5);
    });

    it('caps cutoffDay to the number of days in the current month', () => {
      expect(calculateEffectiveCutoffDay(31, 28)).toBe(28);
      expect(calculateEffectiveCutoffDay(31, 29)).toBe(29);
      expect(calculateEffectiveCutoffDay(31, 30)).toBe(30);
      expect(calculateEffectiveCutoffDay(15, 28)).toBe(15);
    });
  });

  describe('evaluateQualifyingOverdueInvoices', () => {
    it('UTC-4 regression: does NOT classify YYYY-MM-01 dueDate as prior month when evaluated on day 1 with cutoffDay=1', () => {
      const now = DateTime.fromISO('2026-10-01T01:00:00', { zone: CARACAS_ZONE });
      const invString = makeInvoice('2026-10-01');
      const invUtcDate = makeInvoice(new Date('2026-10-01T00:00:00.000Z'));

      expect(evaluateQualifyingOverdueInvoices([invString, invUtcDate], now, 1)).toEqual([]);
    });

    it('suspends on day 2 when cutoffDay=1 and dueDate is YYYY-MM-01 (now.day > effectiveCutoffDay)', () => {
      const now = DateTime.fromISO('2026-10-02T01:00:00', { zone: CARACAS_ZONE });
      const inv = makeInvoice(new Date('2026-10-01T00:00:00.000Z'));

      expect(evaluateQualifyingOverdueInvoices([inv], now, 1)).toEqual([inv]);
    });

    it('does NOT suspend on cutoffDay=5 during day 5, and DOES suspend on day 6', () => {
      const inv = makeInvoice('2026-10-05');
      const day5 = DateTime.fromISO('2026-10-05T01:00:00', { zone: CARACAS_ZONE });
      const day6 = DateTime.fromISO('2026-10-06T01:00:00', { zone: CARACAS_ZONE });

      expect(evaluateQualifyingOverdueInvoices([inv], day5, 5)).toEqual([]);
      expect(evaluateQualifyingOverdueInvoices([inv], day6, 5)).toEqual([inv]);
    });

    it('suspends immediately on day 1 when there is an overdue invoice from a prior month even if cutoffDay=15', () => {
      const now = DateTime.fromISO('2026-10-01T01:00:00', { zone: CARACAS_ZONE });
      const priorInv = makeInvoice('2026-09-05');

      expect(evaluateQualifyingOverdueInvoices([priorInv], now, 15)).toEqual([priorInv]);
    });

    it('handles cutoffDay=31 in February (28 days): does not suspend on Feb 28, suspends on Mar 1 via prior month', () => {
      const feb28 = DateTime.fromISO('2026-02-28T01:00:00', { zone: CARACAS_ZONE });
      const mar1 = DateTime.fromISO('2026-03-01T01:00:00', { zone: CARACAS_ZONE });
      const inv = makeInvoice('2026-02-28');

      const effectiveFeb = calculateEffectiveCutoffDay(31, feb28.daysInMonth);
      expect(effectiveFeb).toBe(28);
      expect(evaluateQualifyingOverdueInvoices([inv], feb28, effectiveFeb)).toEqual([]);

      const effectiveMar = calculateEffectiveCutoffDay(31, mar1.daysInMonth);
      expect(evaluateQualifyingOverdueInvoices([inv], mar1, effectiveMar)).toEqual([inv]);
    });
  });

  describe('formatSuspensionReason', () => {
    it('formats automated suspension reason with cutoff day and count', () => {
      expect(formatSuspensionReason(5, 2)).toBe(
        'Suspendido automáticamente por corte de pago sin saldar (Día 5): 2 factura(s) vencida(s)',
      );
    });
  });
});
