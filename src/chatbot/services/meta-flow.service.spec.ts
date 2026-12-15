import { ConfigType } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import config from '../../config/configurations';
import { FlowActionHandler } from '../steps/flow-handler.interface';
import { MetaFlowService } from './meta-flow.service';

describe('MetaFlowService', () => {
  let service: MetaFlowService;
  let consultationHandler: FlowActionHandler;
  let invoiceHandler: FlowActionHandler;

  beforeEach(() => {
    const mockConfig = {
      meta: { flowPrivateKey: 'key', flowPassphrase: 'pass' },
    } as unknown as ConfigType<typeof config>;

    invoiceHandler = {
      canHandle: vi.fn((p) => p.data?.action === 'fetch_invoices'),
      handle: vi.fn().mockResolvedValue({ screen: 'SCREEN_INVOICES', data: {} }),
    };

    consultationHandler = {
      canHandle: vi.fn((p) => p.data?.action === 'fetch_consultation_slots'),
      handle: vi.fn().mockResolvedValue({
        screen: 'SCREEN_CONSULTATION_SLOT_CONFIRM',
        data: { has_slots: true },
      }),
    };

    service = new MetaFlowService(mockConfig, [invoiceHandler, consultationHandler]);
  });

  it('responde health checks PING para flujo de pagos y consultas', async () => {
    expect(await service.actionRouter({ action: 'PING' })).toEqual({
      screen: 'SCREEN_IDENTIFICATION',
      data: { status: 'active' },
    });
    expect(
      await service.actionRouter({ action: 'PING', screen: 'SCREEN_CONSULTATION_IDENTIFICATION' }),
    ).toEqual({
      screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      data: { status: 'active' },
    });
  });

  it('responde INIT para flujo de pagos y consultas con campos v7.3', async () => {
    expect(await service.actionRouter({ action: 'INIT' })).toEqual({
      screen: 'SCREEN_IDENTIFICATION',
      data: {},
    });
    expect(
      await service.actionRouter({ action: 'INIT', screen: 'SCREEN_CONSULTATION_IDENTIFICATION' }),
    ).toEqual({
      screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      data: { has_error: false, error_title: '', error_text: '' },
    });
  });

  it('valida campos requeridos en acciones de consulta antes de delegar a handlers', async () => {
    const missingDoc = await service.actionRouter({
      action: 'DATA_EXCHANGE',
      screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      data: { action: 'fetch_consultation_affiliates', doc_type: 'V' },
    });
    expect(missingDoc.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(missingDoc.data.has_error).toBe(true);

    const missingSlotFields = await service.actionRouter({
      action: 'DATA_EXCHANGE',
      screen: 'SCREEN_CONSULTATION_DATE',
      data: { action: 'fetch_consultation_slots', doctor_id: 'doc-1' },
    });
    expect(missingSlotFields.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(missingSlotFields.data.has_error).toBe(true);
    expect(consultationHandler.handle).not.toHaveBeenCalled();
  });

  it('delega acciones válidas al handler correspondiente en FLOW_HANDLERS', async () => {
    const res = await service.actionRouter({
      action: 'DATA_EXCHANGE',
      screen: 'SCREEN_CONSULTATION_DATE',
      data: {
        action: 'fetch_consultation_slots',
        contract_person_id: 'cp-1',
        doctor_id: 'doc-1',
        consultation_date: '2026-12-02',
      },
    });
    expect(consultationHandler.handle).toHaveBeenCalled();
    expect(res.screen).toBe('SCREEN_CONSULTATION_SLOT_CONFIRM');
  });
});
