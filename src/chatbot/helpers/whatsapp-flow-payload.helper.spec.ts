import { describe, expect, it } from 'vitest';
import {
  buildFlowInteractivePayload,
  buildGreetingMenuButtons,
  buildInteractiveButtonsPayload,
  buildTemplateMessagePayload,
  sanitizeWhatsAppPhone,
} from './whatsapp-flow-payload.helper';

describe('whatsapp-flow-payload.helper', () => {
  it('sanitizeWhatsAppPhone elimina caracteres no numéricos', () => {
    expect(sanitizeWhatsAppPhone('+58 (414) 123-4567')).toBe('584141234567');
    expect(sanitizeWhatsAppPhone('')).toBe('');
  });

  it('buildGreetingMenuButtons incluye las 3 opciones principales de Helena', () => {
    const buttons = buildGreetingMenuButtons();
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.reply.id)).toEqual([
      'info_planes',
      'realizar_pago',
      'agendar_consulta',
    ]);
    expect(buttons[2].reply.title).toBe('Agendar Consulta 🩺');
  });

  it('buildFlowInteractivePayload preserva los defaults del flujo de pagos', () => {
    const payload = buildFlowInteractivePayload({
      to: '584141234567',
      bodyText: 'Completa tus datos',
      flowId: 'pay-flow-1',
      flowToken: 'tok-1',
      flowMode: 'draft',
    });

    expect(payload).toMatchObject({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '584141234567',
      type: 'interactive',
      interactive: {
        type: 'flow',
        header: { type: 'text', text: 'Pago de Facturas' },
        body: { text: 'Completa tus datos' },
        footer: { text: 'Sirca Plan de salud' },
        action: {
          name: 'flow',
          parameters: {
            mode: 'draft',
            flow_message_version: '3',
            flow_token: 'tok-1',
            flow_id: 'pay-flow-1',
            flow_cta: 'Realizar pago',
            flow_action: 'navigate',
            flow_action_payload: { screen: 'SCREEN_IDENTIFICATION' },
          },
        },
      },
    });
  });

  it('buildFlowInteractivePayload soporta parametrización para flujo de consultas', () => {
    const payload = buildFlowInteractivePayload({
      to: '584141234567',
      bodyText: 'Agenda tu consulta médica',
      flowId: 'cons-flow-9',
      flowToken: 'tok-2',
      flowMode: 'published',
      headerText: 'Agendar Consulta Médica',
      ctaText: 'Agendar consulta',
      flowAction: 'navigate',
      screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
      data: { channel: 'WHATSAPP' },
    });

    expect(payload.interactive.header.text).toBe('Agendar Consulta Médica');
    expect(payload.interactive.action.parameters).toMatchObject({
      mode: 'published',
      flow_id: 'cons-flow-9',
      flow_cta: 'Agendar consulta',
      flow_action: 'navigate',
      flow_action_payload: {
        screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
        data: { channel: 'WHATSAPP' },
      },
    });
  });

  it('buildInteractiveButtonsPayload arma payload de botones', () => {
    const payload = buildInteractiveButtonsPayload('58414', 'Hola', buildGreetingMenuButtons());
    expect(payload.type).toBe('interactive');
    expect(payload.interactive.type).toBe('button');
    expect(payload.interactive.action.buttons).toHaveLength(3);
  });

  it('buildTemplateMessagePayload arma componentes con flowToken y quick_reply', () => {
    const built = buildTemplateMessagePayload({
      to: '584141234567',
      templateName: 'primer_recordatorio',
      languageCode: 'es',
      variables: { nombre: 'Ana', monto: '10.00$' },
      flowToken: 'REMINDER_1',
      buttonPayloads: ['APPROVE_1'],
    });

    expect(built.templatePayload.name).toBe('primer_recordatorio');
    expect(built.components).toHaveLength(3);
    expect(built.requestBody).toMatchObject({
      messaging_product: 'whatsapp',
      to: '584141234567',
      type: 'template',
    });
  });
});
