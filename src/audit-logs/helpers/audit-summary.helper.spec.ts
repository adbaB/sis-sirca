import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { buildSemanticSummary, extractEntityIdentifiers } from './audit-summary.helper';

describe('audit-summary.helper', () => {
  it('extracts entityId from params and entityCode from response', () => {
    const result = extractEntityIdentifiers(
      { id: 'pay-uuid-1' },
      {},
      { id: 'pay-uuid-1', reference: '984512', amount: 50 },
      {
        module: AUDIT_MODULES.PAYMENTS,
        action: 'PAYMENT_APPROVE',
        label: 'Aprobó pago',
        entityType: 'Payment',
        entityIdParam: 'id',
      },
    );

    expect(result).toEqual({
      entityId: 'pay-uuid-1',
      entityCode: 'Ref. 984512',
    });
  });

  it('builds readable non-clinical summary including amount and failure reason', () => {
    const def = {
      module: AUDIT_MODULES.PAYMENTS,
      action: 'PAYMENT_APPROVE',
      label: 'Aprobó pago',
      entityType: 'Payment',
    };

    expect(
      buildSemanticSummary({
        definition: def,
        status: 'SUCCESS',
        entityCode: 'Ref. 984512',
        responseBody: { amount: 50 },
      }),
    ).toBe('Aprobó pago (Ref. 984512) por $50.00');

    expect(
      buildSemanticSummary({
        definition: def,
        status: 'FAILURE',
        entityCode: 'Ref. 984512',
        errorMessage: 'El pago ya estaba aprobado',
      }),
    ).toBe('Falló — Aprobó pago (Ref. 984512): El pago ya estaba aprobado');
  });

  it('omits financial amounts on clinical actions unless explicitly in entityCode', () => {
    const summary = buildSemanticSummary({
      definition: {
        module: AUDIT_MODULES.EVENTUALITIES,
        action: 'EVENTUALITY_SAVE_APS',
        label: 'Guardó atención médica APS',
        isClinical: true,
      },
      status: 'SUCCESS',
      entityCode: 'SIN-2026-0412',
      requestBody: { amount: 120 },
    });

    expect(summary).toBe('Guardó atención médica APS (SIN-2026-0412)');
  });
});
