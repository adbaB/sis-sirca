import { normalizeWhatsappPhone } from '../../chatbot/utils/phone.util';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';

const WHATSAPP_ACTOR_PREFIX = 'WHATSAPP:';

/**
 * Extrae el teléfono normalizado del actor si la acción se originó desde el bot de WhatsApp.
 */
export function extractWhatsappActorPhone(userId?: string): string | undefined {
  if (!userId || !userId.startsWith(WHATSAPP_ACTOR_PREFIX)) return undefined;
  const rawPhone = userId.slice(WHATSAPP_ACTOR_PREFIX.length);
  return normalizeWhatsappPhone(rawPhone) ?? undefined;
}

/**
 * Normaliza y deduplica la lista de teléfonos destino, excluyendo opcionalmente al actor
 * de WhatsApp que ya recibirá su mensaje de respuesta directa.
 */
export function deduplicateNotificationPhones(
  phones: readonly string[],
  excludeNormalizedPhone?: string,
): string[] {
  const seen = new Set<string>();
  const excluded = excludeNormalizedPhone ? normalizeWhatsappPhone(excludeNormalizedPhone) : null;
  const result: string[] = [];

  for (const raw of phones) {
    const normalized = normalizeWhatsappPhone(raw);
    if (!normalized) continue;
    if (excluded && normalized === excluded) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

/**
 * Traduce el tipo de eventualidad a una etiqueta legible en español.
 */
export function getEventualityTypeLabel(type: EventualityType): string {
  switch (type) {
    case EventualityType.HOSPITALIZATION:
      return 'Hospitalización';
    case EventualityType.APS:
      return 'Atención Primaria (APS)';
    case EventualityType.CONSULTATION:
      return 'Consulta';
    case EventualityType.STUDY:
      return 'Estudio';
    case EventualityType.EMERGENCY:
    default:
      return 'Emergencia';
  }
}

/**
 * Construye el mensaje de difusión por WhatsApp al aprobar una eventualidad.
 */
export function buildEventualityApprovalBroadcastMessage(eventuality: Eventuality): string {
  const typeLabel = getEventualityTypeLabel(eventuality.type);
  return (
    `✅ EVENTUALIDAD APROBADA - SIRCA\n` +
    `La solicitud de ${typeLabel} ha sido aprobada exitosamente.\n\n` +
    `• Nro de Eventualidad: ${eventuality.claimNumber}\n` +
    `• Paciente: ${eventuality.person?.name ?? 'Afiliado'}\n` +
    `• Clínica: ${eventuality.clinicName}\n` +
    `• Cobertura Reservada: $${Number(eventuality.reservedCoverageAmount).toFixed(2)}\n` +
    `• Aprobado por: ${eventuality.approvedBy}`
  );
}

/**
 * Construye el mensaje de difusión por WhatsApp al rechazar una eventualidad.
 */
export function buildEventualityRejectionBroadcastMessage(
  eventuality: Eventuality,
  rejectedBy: string,
): string {
  const typeLabel = getEventualityTypeLabel(eventuality.type);
  return (
    `❌ EVENTUALIDAD RECHAZADA - SIRCA\n` +
    `La solicitud de ${typeLabel} ha sido rechazada.\n\n` +
    `• Paciente: ${eventuality.person?.name ?? 'Afiliado'}\n` +
    `• Clínica: ${eventuality.clinicName}\n` +
    `• Motivo: ${eventuality.rejectionReason}\n` +
    `• Rechazado por: ${rejectedBy}`
  );
}
