import { DateTime } from 'luxon';
import { Invoice } from '../../billing/invoices/entities/invoice.entity';
import { normalizeDateOnly } from '../../common/utils/date.util';
import { DEFAULT_CUTOFF_DAY } from '../constants/contract.constants';

/**
 * Calcula el día de corte efectivo ajustándolo al total de días del mes en curso.
 */
export function calculateEffectiveCutoffDay(
  cutoffDay: number | null | undefined,
  daysInMonth: number | undefined,
): number {
  const configured = cutoffDay ?? DEFAULT_CUTOFF_DAY;
  const maxDays = daysInMonth ?? 28;
  return Math.min(configured, maxDays);
}

/**
 * Filtra facturas con deuda que califican para suspensión automática en `America/Caracas`:
 * - Facturas de meses anteriores (`dueDateStr < YYYY-MM-01`) siempre califican.
 * - Facturas del mes en curso solo califican cuando `now.day > effectiveCutoffDay`.
 * Usa comparación calendario `YYYY-MM-DD` vía `normalizeDateOnly` para evitar desfases UTC-4.
 */
export function evaluateQualifyingOverdueInvoices(
  invoicesWithDebt: readonly Invoice[],
  now: DateTime,
  effectiveCutoffDay: number,
): Invoice[] {
  const isPastCutoffThisMonth = now.day > effectiveCutoffDay;
  const currentMonthStartStr = now.startOf('month').toFormat('yyyy-MM-dd');

  return invoicesWithDebt.filter((inv) => {
    const dueDateStr = normalizeDateOnly(inv.dueDate);
    if (!dueDateStr) {
      return false;
    }
    const isPriorMonth = dueDateStr < currentMonthStartStr;
    return isPriorMonth || isPastCutoffThisMonth;
  });
}

/**
 * Genera el motivo estandarizado de suspensión automática por mora.
 */
export function formatSuspensionReason(effectiveCutoffDay: number, overdueCount: number): string {
  return `Suspendido automáticamente por corte de pago sin saldar (Día ${effectiveCutoffDay}): ${overdueCount} factura(s) vencida(s)`;
}
