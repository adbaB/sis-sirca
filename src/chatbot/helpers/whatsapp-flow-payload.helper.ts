import axios from 'axios';
import {
  MetaTemplateComponent,
  MetaTemplateParameter,
  MetaTemplatePayload,
  MetaTemplateVariables,
} from '../interfaces/meta-template.interface';

export interface InteractiveReplyButton {
  readonly type: string;
  readonly reply: { readonly id: string; readonly title: string };
}

export interface SendFlowMessageOptions {
  readonly flowId?: string;
  readonly headerText?: string;
  readonly footerText?: string;
  readonly ctaText?: string;
  readonly flowAction?: 'navigate' | 'data_exchange';
  readonly screen?: string;
  readonly data?: Record<string, unknown>;
}

export interface BuildFlowPayloadParams {
  readonly to: string;
  readonly bodyText: string;
  readonly flowId: string;
  readonly flowToken: string;
  readonly flowMode?: string;
  readonly headerText?: string;
  readonly footerText?: string;
  readonly ctaText?: string;
  readonly flowAction?: 'navigate' | 'data_exchange';
  readonly screen?: string;
  readonly data?: Record<string, unknown>;
}

export interface BuildTemplatePayloadParams {
  readonly to: string;
  readonly templateName: string;
  readonly languageCode: string;
  readonly variables: MetaTemplateVariables;
  readonly flowToken?: string;
  readonly buttonPayloads?: readonly string[];
}

/** Limpia caracteres no numéricos de un número telefónico WhatsApp. */
export function sanitizeWhatsAppPhone(phone: string): string {
  return phone ? phone.replace(/\D/g, '') : '';
}

/** Formatea errores de Axios/Meta Graph API para logging estructurado sin exponer PHI. */
export function formatMetaAxiosError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const statusText = error.response?.statusText;
    const data = error.response?.data;
    const dataStr = data
      ? typeof data === 'object'
        ? JSON.stringify(data)
        : String(data)
      : error.message;
    return `[HTTP ${status ?? 'N/A'}${statusText ? ` ${statusText}` : ''}] Details: ${dataStr}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Botones del menú principal de Helena (máximo 3 botones permitidos por Meta). */
export function buildGreetingMenuButtons(): InteractiveReplyButton[] {
  return [
    { type: 'reply', reply: { id: 'info_planes', title: 'Ver planes 📋' } },
    { type: 'reply', reply: { id: 'realizar_pago', title: 'Pagar mi Plan 💳' } },
    { type: 'reply', reply: { id: 'agendar_consulta', title: 'Agendar Consulta 🩺' } },
  ];
}

/** Construye el payload de mensaje interactivo con botones de respuesta rápida. */
export function buildInteractiveButtonsPayload(
  to: string,
  text: string,
  buttons: readonly InteractiveReplyButton[],
) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text },
      action: { buttons },
    },
  };
}

/** Construye el payload de envío de un Meta Flow manteniendo compatibilidad con pagos y consultas. */
export function buildFlowInteractivePayload(params: BuildFlowPayloadParams) {
  const flowAction = params.flowAction ?? 'navigate';
  const screen = params.screen ?? 'SCREEN_IDENTIFICATION';
  const flowActionPayload: Record<string, unknown> = { screen };
  if (params.data) {
    flowActionPayload.data = params.data;
  }

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: params.to,
    type: 'interactive',
    interactive: {
      type: 'flow',
      header: {
        type: 'text',
        text: params.headerText ?? 'Pago de Facturas',
      },
      body: {
        text: params.bodyText,
      },
      footer: {
        text: params.footerText ?? 'Sirca Plan de salud',
      },
      action: {
        name: 'flow',
        parameters: {
          mode: params.flowMode,
          flow_message_version: '3',
          flow_token: params.flowToken,
          flow_id: params.flowId,
          flow_cta: params.ctaText ?? 'Realizar pago',
          flow_action: flowAction,
          flow_action_payload: flowActionPayload,
        },
      },
    },
  };
}

/** Construye el payload completo para envío de plantillas WhatsApp con variables, Flow y botones. */
export function buildTemplateMessagePayload(params: BuildTemplatePayloadParams) {
  const parameters: MetaTemplateParameter[] = Array.isArray(params.variables)
    ? params.variables.map((val) => ({ type: 'text' as const, text: String(val) }))
    : Object.entries(params.variables).map(([key, value]) =>
        /^\d+$/.test(key)
          ? { type: 'text' as const, text: String(value) }
          : { type: 'text' as const, parameter_name: key, text: String(value) },
      );

  const components: MetaTemplateComponent[] =
    parameters.length > 0 ? [{ type: 'body', parameters }] : [];

  if (params.flowToken) {
    components.push({
      type: 'button',
      sub_type: 'flow',
      index: '0',
      parameters: [
        {
          type: 'action',
          action: {
            flow_token: params.flowToken,
            flow_action_data: { screen: 'SCREEN_IDENTIFICATION' },
          },
        },
      ],
    });
  }

  if (params.buttonPayloads && params.buttonPayloads.length > 0) {
    params.buttonPayloads.forEach((payload, idx) => {
      components.push({
        type: 'button',
        sub_type: 'quick_reply',
        index: String(idx),
        parameters: [{ type: 'payload', payload }],
      });
    });
  }

  const templatePayload: MetaTemplatePayload = {
    name: params.templateName,
    language: { code: params.languageCode },
    ...(components.length > 0 ? { components } : {}),
  };

  return {
    components,
    templatePayload,
    requestBody: {
      messaging_product: 'whatsapp',
      to: params.to,
      type: 'template',
      template: templatePayload,
    },
  };
}
