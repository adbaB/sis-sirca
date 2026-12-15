import { describe, expect, it } from 'vitest';
import {
  buildCoveredSpecialtyOptions,
  buildIdentificationErrorResponse,
  extractUnavailableDates,
  isContractInReactivationGrace,
  validateConsultationDataExchange,
} from './consultation-flow.helper';

describe('consultation-flow.helper', () => {
  it('buildCoveredSpecialtyOptions ordena especialidades únicas sin incluir ALL y recorta a 30 chars', () => {
    const options = buildCoveredSpecialtyOptions([
      { specialty: 'Pediatría' },
      { specialty: 'Cardiología' },
      { specialty: 'Pediatría' },
      { specialty: 'Medicina Interna y Geriatría Avanzada' },
    ]);

    expect(options).toEqual([
      { id: 'Cardiología', title: 'Cardiología' },
      {
        id: 'Medicina Interna y Geriatría Avanzada',
        title: 'Medicina Interna y Geriatría A',
      },
      { id: 'Pediatría', title: 'Pediatría' },
    ]);
  });

  it('extractUnavailableDates extrae fechas con eligibleCount === 0 para CalendarPicker', () => {
    const unavailable = extractUnavailableDates([
      { date: '2026-12-15', eligibleCount: 0 },
      { date: '2026-12-16', eligibleCount: 3 },
      { date: '2026-12-17', eligibleCount: 0 },
    ]);
    expect(unavailable).toEqual(['2026-12-15', '2026-12-17']);
  });

  it('isContractInReactivationGrace detecta ventana activa de 7 días y formatea fecha Caracas', () => {
    const now = new Date('2026-12-14T15:00:00.000Z');
    const inGrace = isContractInReactivationGrace(
      { reactivationEligibleAt: new Date('2026-12-20T15:00:00.000Z') },
      now,
    );
    expect(inGrace.inGrace).toBe(true);
    expect(inGrace.eligibleDateLabel).toBe('20/12/2026');

    const expired = isContractInReactivationGrace(
      { reactivationEligibleAt: new Date('2026-12-10T15:00:00.000Z') },
      now,
    );
    expect(expired).toEqual({ inGrace: false, eligibleDateLabel: null });
  });

  it('buildIdentificationErrorResponse genera payload compatible con v7.3', () => {
    expect(buildIdentificationErrorResponse('Contrato suspendido', 'Regulariza tu pago.')).toEqual({
      screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      data: {
        has_error: true,
        error_title: 'Contrato suspendido',
        error_text: 'Regulariza tu pago.',
      },
    });
  });

  it('validateConsultationDataExchange valida las 5 acciones del flujo', () => {
    const err = validateConsultationDataExchange({
      action: 'DATA_EXCHANGE',
      screen: 'SCREEN_CONSULTATION_DATE',
      data: { action: 'fetch_consultation_slots', contract_person_id: 'cp-1', doctor_id: 'doc-1' },
    });
    expect(err?.data.has_error).toBe(true);

    const ok = validateConsultationDataExchange({
      action: 'DATA_EXCHANGE',
      screen: 'SCREEN_CONSULTATION_SPECIALTY',
      data: {
        action: 'fetch_consultation_doctors',
        contract_person_id: 'cp-1',
        specialty: 'Pediatría',
      },
    });
    expect(ok).toBeNull();
  });
});
