import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { Steps } from '../enums/steps.enum';
import type { UserState } from '../interfaces/userState.interface';
import type { MetaMessage } from '../interfaces/webhook.interface';

/** Formatea mensaje WhatsApp de aprobación o rechazo de eventualidad. */
export function formatEventualityDecisionMessage(
  isApprove: boolean,
  ev: {
    claimNumber?: string | null;
    person?: { name?: string };
    clinicName?: string | null;
    reservedCoverageAmount?: number;
  },
): string {
  if (isApprove) {
    return (
      `✅ *SOLICITUD APROBADA EXITOSAMENTE*\n\n` +
      `• Nro. de Eventualidad: *${ev.claimNumber}*\n` +
      `• Paciente: ${ev.person?.name || 'Afiliado'}\n` +
      `• Clínica: ${ev.clinicName}\n` +
      `• Cobertura Reservada: $${Number(ev.reservedCoverageAmount || 0).toFixed(2)}\n\n` +
      `El caso ha pasado a estado *Proceso Clínico* y ya cuenta con cobertura autorizada.`
    );
  }
  return (
    `❌ *SOLICITUD RECHAZADA*\n\n` +
    `• Paciente: ${ev.person?.name || 'Afiliado'}\n` +
    `• Clínica: ${ev.clinicName}\n` +
    `• Estado: *RECHAZADO*\n\n` +
    `La atención solicitada ha sido denegada. No se reservó cobertura en la póliza.`
  );
}

/** Extrae el texto o ID de botón entrante de un mensaje de Meta Webhook. */
export function extractIncomingMetaText(message: MetaMessage): string {
  if (message.text?.body) return message.text.body.trim();
  if (message.interactive?.button_reply?.id) return message.interactive.button_reply.id;
  if (message.button?.payload) return message.button.payload;
  if (message.button?.text) return message.button.text;
  return '';
}

/** Mapea la respuesta terminal del Flow de pagos al estado AWAITING_CAPTURE en Redis. */
export function buildPaymentCaptureState(
  state: UserState,
  flowData: {
    selected_invoices?: string[];
    payment_method?: string;
    total_amount?: string;
    doc_number?: string;
    doc_type?: TypeIdentityCard;
  },
): UserState {
  return {
    ...state,
    step: Steps.AWAITING_CAPTURE,
    selected_invoices: flowData.selected_invoices,
    payment_method: flowData.payment_method,
    total_amount: flowData.total_amount,
    identity_card: flowData.doc_number || undefined,
    type_identity_card: flowData.doc_type || undefined,
  };
}
