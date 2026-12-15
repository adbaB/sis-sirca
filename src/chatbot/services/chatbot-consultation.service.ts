import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { DomainException } from '../../common/exceptions/domain-exception.base';
import config from '../../config/configurations';
import { BookingChannel } from '../../eventualities/enums/consultation-fairness.enum';
import { DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS } from '../../eventualities/helpers/consultation-reschedule.helper';
import { EventualityConsultationLifecycleService } from '../../eventualities/services/eventuality-consultation-lifecycle.service';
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
    @Inject(forwardRef(() => EventualityConsultationLifecycleService))
    private readonly lifecycleService: EventualityConsultationLifecycleService,
  ) {}

  async initConsultationFlow(phone: string): Promise<void> {
    const flowId = this.configService.meta.consultationFlowId;
    const messageId = flowId
      ? await this.metaWhatsappService.sendFlowMessage(
          phone,
          '¡Con gusto! Completa este formulario para agendar una nueva cita médica o reagendar una cita activa. 🩺',
          {
            flowId,
            headerText: 'Citas Médicas SIRCA',
            ctaText: 'Gestionar cita',
            flowAction: 'navigate',
            screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
            data: { has_error: false, error_title: '', error_text: '' },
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
    const isReschedule = flowData.flow_mode === 'reschedule';
    const contractPersonId = flowData.contract_person_id?.trim();
    const personId = flowData.person_id?.trim();
    const doctorId = flowData.doctor_id?.trim();
    const slotIso = flowData.slot_iso?.trim();
    const eventualityId = flowData.eventuality_id?.trim();

    if (!contractPersonId || !slotIso || (isReschedule ? !eventualityId : !personId || !doctorId)) {
      await this.stateService.clearState(phone);
      await this.metaWhatsappService.sendMessage(
        phone,
        'Faltaron datos para confirmar tu cita médica. Escribe "Hola" para intentar nuevamente.',
      );
      return;
    }

    if (isReschedule && eventualityId) {
      return this.completeReschedule(phone, {
        eventualityId,
        contractPersonId,
        doctorId,
        slotIso,
        notes: flowData.notes?.trim() || undefined,
      });
    }

    try {
      const scheduled = await this.eventualityConsultationService.scheduleConsultation({
        contractPersonId,
        personId: personId!,
        doctorId: doctorId!,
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
          `Te esperamos puntual. Si necesitas reagendar, escríbenos *"Hola"* → *"Citas Médicas"* al menos 24 horas antes de tu cita.`,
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

  private async completeReschedule(
    phone: string,
    params: {
      readonly eventualityId: string;
      readonly contractPersonId: string;
      readonly doctorId?: string;
      readonly slotIso: string;
      readonly notes?: string;
    },
  ): Promise<void> {
    try {
      const updated = await this.lifecycleService.rescheduleConsultation(
        params.eventualityId,
        { scheduledAt: params.slotIso, notes: params.notes },
        undefined,
        {
          bookingChannel: BookingChannel.WHATSAPP,
          minHoursBefore: DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
          enforceFairness: true,
          expectedContractPersonId: params.contractPersonId,
        },
      );

      await this.stateService.clearState(phone);
      const formattedDate = formatCaracasAppointmentDateTime(
        updated.admissionDate ?? params.slotIso,
      );
      const doctorFullName = updated.doctor
        ? `Dr(a). ${updated.doctor.firstName} ${updated.doctor.lastName} (${updated.doctor.specialty})`
        : 'Médico asignado';

      this.logger.log(
        `Consulta reagendada vía WhatsApp eventualityId=${updated.id} contractPersonId=${params.contractPersonId} doctorId=${updated.doctorId ?? params.doctorId ?? 'N/A'}`,
      );

      await this.metaWhatsappService.sendMessage(
        phone,
        `✅ *CITA MÉDICA REAGENDADA*\n\n` +
          `• Nro. de Cita: *${updated.claimNumber}*\n` +
          `• Paciente: ${updated.person?.name || 'Afiliado'}\n` +
          `• Médico: ${doctorFullName}\n` +
          `• Nueva Fecha y Hora: *${formattedDate}*\n` +
          `• Lugar: ${updated.clinicName || 'Consultorio SIRCA'}\n\n` +
          `Recuerda que cualquier cambio posterior debe realizarse con al menos 24 horas de antelación. Si necesitas algo más, escribe *"Hola"*.`,
      );
    } catch (error) {
      await this.stateService.clearState(phone);
      const message = this.formatScheduleErrorMessage(error);
      this.logger.warn(
        `No se pudo reagendar consulta vía WhatsApp eventualityId=${params.eventualityId} contractPersonId=${params.contractPersonId}: ${error instanceof Error ? error.message : String(error)}`,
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
