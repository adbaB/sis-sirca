import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { DomainException } from '../../common/exceptions/domain-exception.base';
import config from '../../config/configurations';
import { BookingChannel } from '../../eventualities/enums/consultation-fairness.enum';
import { EventualityConsultationService } from '../../eventualities/services/eventuality-consultation.service';
import { Steps } from '../enums/steps.enum';
import { formatCaracasAppointmentDateTime } from '../helpers/consultation-flow.helper';
import { ConsultationFlowCompletionData } from '../interfaces/flow.interface';
import { ChatbotStateService } from './chatbot-state.service';
import { MetaWhatsappService } from './meta-whatsapp.service';

@Injectable()
export class ChatbotConsultationService {
  private readonly logger = new Logger(ChatbotConsultationService.name);

  constructor(
    @Inject(config.KEY) private readonly configService: ConfigType<typeof config>,
    private readonly metaWhatsappService: MetaWhatsappService,
    private readonly stateService: ChatbotStateService,
    @Inject(forwardRef(() => EventualityConsultationService))
    private readonly eventualityConsultationService: EventualityConsultationService,
  ) {}

  async initConsultationFlow(phone: string): Promise<void> {
    const flowId = this.configService.meta.consultationFlowId;
    const messageId = flowId
      ? await this.metaWhatsappService.sendFlowMessage(
          phone,
          '¡Con gusto! Completa este formulario para elegir el afiliado, médico y horario de tu consulta. 🩺',
          {
            flowId,
            headerText: 'Agendar Consulta Médica',
            ctaText: 'Agendar consulta',
            flowAction: 'navigate',
            screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
          },
        )
      : null;

    if (!messageId) {
      await this.stateService.clearState(phone);
      await this.metaWhatsappService.sendMessage(
        phone,
        'En este momento no pudimos abrir el formulario de consultas médicas. Por favor intenta más tarde o escribe "Hola" para volver al menú.',
      );
      return;
    }

    await this.stateService.setState(phone, {
      step: Steps.AWAITING_CONSULTATION_FLOW_INTERACTION,
      flow_type: 'CONSULTATION',
      consultation_flow_message_id: messageId,
    });
  }

  async completeConsultationFromFlow(
    phone: string,
    flowData: ConsultationFlowCompletionData,
  ): Promise<void> {
    const contractPersonId = flowData.contract_person_id?.trim();
    const personId = flowData.person_id?.trim();
    const doctorId = flowData.doctor_id?.trim();
    const slotIso = flowData.slot_iso?.trim();

    if (!contractPersonId || !personId || !doctorId || !slotIso) {
      await this.stateService.clearState(phone);
      await this.metaWhatsappService.sendMessage(
        phone,
        'Faltaron datos para confirmar tu cita médica. Escribe "Hola" para intentar nuevamente.',
      );
      return;
    }

    try {
      const scheduled = await this.eventualityConsultationService.scheduleConsultation({
        contractPersonId,
        personId,
        doctorId,
        scheduledAt: slotIso,
        notes: flowData.notes?.trim() || undefined,
        bookingChannel: BookingChannel.WHATSAPP,
      });

      await this.stateService.clearState(phone);
      const formattedDate = formatCaracasAppointmentDateTime(scheduled.admissionDate ?? slotIso);
      const doctorFullName = scheduled.doctor
        ? `Dr(a). ${scheduled.doctor.firstName} ${scheduled.doctor.lastName} (${scheduled.doctor.specialty})`
        : 'Médico asignado';

      this.logger.log(
        `Consulta agendada vía WhatsApp eventualityId=${scheduled.id} contractPersonId=${contractPersonId} doctorId=${doctorId}`,
      );

      await this.metaWhatsappService.sendMessage(
        phone,
        `✅ *CONSULTA MÉDICA CONFIRMADA*\n\n` +
          `• Nro. de Cita: *${scheduled.claimNumber}*\n` +
          `• Paciente: ${scheduled.person?.name || 'Afiliado'}\n` +
          `• Médico: ${doctorFullName}\n` +
          `• Fecha y Hora: *${formattedDate}*\n` +
          `• Lugar: ${scheduled.clinicName || 'Consultorio SIRCA'}\n\n` +
          `Te esperamos puntual. Si necesitas algo más, escribe *"Hola"*.`,
      );
    } catch (error) {
      await this.stateService.clearState(phone);
      const message = this.formatScheduleErrorMessage(error);
      this.logger.warn(
        `No se pudo agendar consulta vía WhatsApp contractPersonId=${contractPersonId} doctorId=${doctorId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.metaWhatsappService.sendMessage(phone, message);
    }
  }

  private formatScheduleErrorMessage(error: unknown): string {
    const baseMessage =
      error instanceof Error && error.message
        ? error.message
        : 'No fue posible agendar la consulta en el horario seleccionado.';
    let nextOpeningDate: string | null = null;
    if (error instanceof DomainException && error.details && typeof error.details === 'object') {
      const candidate = (error.details as { nextOpeningDate?: unknown }).nextOpeningDate;
      if (typeof candidate === 'string' && candidate.trim().length > 0) {
        nextOpeningDate = candidate.trim();
      }
    }
    const openingHint = nextOpeningDate
      ? `\n\n📅 Próxima fecha disponible estimada: *${nextOpeningDate}*.`
      : '';
    return (
      `⚠️ *No pudimos confirmar tu cita*\n\n${baseMessage}${openingHint}\n\n` +
      `Escribe *"Hola"* para elegir otro horario o médico disponible.`
    );
  }
}
