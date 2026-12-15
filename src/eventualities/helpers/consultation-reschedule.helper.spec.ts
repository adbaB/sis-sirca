import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
  evaluateRescheduleWindow,
} from './consultation-reschedule.helper';

describe('consultation-reschedule.helper', () => {
  const now = new Date('2026-12-15T14:00:00.000Z'); // 10:00 AM America/Caracas

  it('permite reagendar cuando faltan exactamente 24 horas', () => {
    const exact24h = '2026-12-16T10:00:00.000-04:00';
    const res = evaluateRescheduleWindow(exact24h, now, DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS);
    expect(res).toEqual({ status: 'ALLOWED', canReschedule: true, hoursRemaining: 24 });
  });

  it('permite reagendar cuando faltan más de 24 horas', () => {
    const in48h = new Date('2026-12-17T14:00:00.000Z');
    const res = evaluateRescheduleWindow(in48h, now);
    expect(res.canReschedule).toBe(true);
    expect(res.hoursRemaining).toBe(48);
  });

  it('bloquea reagendar cuando faltan 23 horas y 59 minutos', () => {
    const under24h = '2026-12-16T09:59:00.000-04:00';
    const res = evaluateRescheduleWindow(under24h, now);
    expect(res.canReschedule).toBe(false);
    if (res.status === 'BLOCKED') {
      expect(res.reason).toContain('24 horas');
      expect(res.hoursRemaining).toBeCloseTo(23.983, 2);
    }
  });

  it('bloquea reagendar cuando la cita ya ocurrió o la fecha es nula', () => {
    const past = evaluateRescheduleWindow('2026-12-15T09:00:00.000-04:00', now);
    expect(past.canReschedule).toBe(false);
    if (past.status === 'BLOCKED') {
      expect(past.reason).toContain('ya ocurrió');
    }

    const nullRes = evaluateRescheduleWindow(null, now);
    expect(nullRes.canReschedule).toBe(false);
  });
});
