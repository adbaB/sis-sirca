import { Logger } from '@nestjs/common';
import { WHATSAPP_TEMPLATES } from '../../chatbot/constants/whatsapp-templates.contants';
import { MetaWhatsappService } from '../../chatbot/services/meta-whatsapp.service';
import { normalizeWhatsappPhone } from '../../chatbot/utils/phone.util';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { Eventuality } from '../entities/eventuality.entity';

/**
 * Envía notificación interactiva post-commit por WhatsApp con botones APPROVE_/REJECT_.
 * Si falla el envío de plantilla, hace fallback a mensaje de texto sin PHI en logs.
 */
export async function sendHospitalizationRequestAlert(
  systemSettingsService: SystemSettingsService,
  metaWhatsappService: MetaWhatsappService,
  logger: Logger,
  params: {
    eventuality: Eventuality;
    patientName: string;
    remainingCoverage: number;
    admissionReason: string;
  },
): Promise<void> {
  const { eventuality, patientName, remainingCoverage, admissionReason } = params;
  try {
    const phonesStr = (await systemSettingsService.get('EVENTUALITY_ALERT_PHONES', '')) || '';
    const phones = phonesStr
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (phones.length === 0) return;

    const templateName =
      (await systemSettingsService.get(
        'EVENTUALITY_ALERT_TEMPLATE',
        WHATSAPP_TEMPLATES.LOW_COVERAGE_ALERT,
      )) || WHATSAPP_TEMPLATES.LOW_COVERAGE_ALERT;

    const templateVariables: Record<string, string | number> = {
      paciente: patientName || 'Afiliado',
      clinica: eventuality.clinicName || 'No indicada',
      razon_ingreso: admissionReason,
      cobertura_restante: `$${remainingCoverage.toFixed(2)}`,
    };
    const buttonPayloads = [`APPROVE_${eventuality.id}`, `REJECT_${eventuality.id}`];
    const fallbackMessage =
      `🏥 NUEVA SOLICITUD DE HOSPITALIZACIÓN - SIRCA\n` +
      `• Paciente: ${patientName}\n• Clínica: ${eventuality.clinicName || 'No indicada'}\n` +
      `• Motivo: ${admissionReason}\n• Cobertura Disponible: $${remainingCoverage.toFixed(2)}`;

    for (const rawPhone of phones) {
      const phone = normalizeWhatsappPhone(rawPhone);
      if (!phone) continue;
      try {
        await metaWhatsappService.sendTemplateMessage(
          phone,
          templateName,
          templateVariables,
          undefined,
          undefined,
          buttonPayloads,
        );
      } catch {
        try {
          await metaWhatsappService.sendMessage(phone, fallbackMessage);
        } catch {
          logger.warn(`No se pudo enviar notificación WhatsApp eventualityId=${eventuality.id}`);
        }
      }
    }
  } catch {
    logger.error(`Error enviando alerta de hospitalización eventualityId=${eventuality.id}`);
  }
}
