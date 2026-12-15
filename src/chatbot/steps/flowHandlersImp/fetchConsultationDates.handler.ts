import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Repository } from 'typeorm';
import { CARACAS_ZONE } from '../../../common/utils/date.util';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { Eventuality } from '../../../eventualities/entities/eventuality.entity';
import { EventualityStatus } from '../../../eventualities/enums/eventuality.enum';
import {
  DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
  evaluateRescheduleWindow,
} from '../../../eventualities/helpers/consultation-reschedule.helper';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import {
  buildIdentificationErrorResponse,
  extractUnavailableDates,
  formatCaracasAppointmentDateTime,
} from '../../helpers/consultation-flow.helper';
import type {
  FetchConsultationDatesData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationDatesHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(Doctor) private readonly doctorRepo: Repository<Doctor>,
    @InjectRepository(Eventuality) private readonly eventualityRepo: Repository<Eventuality>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const a = payload.data?.action;
    return (
      a === 'fetch_consultation_dates' ||
      (!a &&
        (payload.screen === 'SCREEN_CONSULTATION_DOCTOR' ||
          payload.screen === 'SCREEN_CONSULTATION_MANAGE_EXISTING'))
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { flow_mode, eventuality_id, contract_person_id, person_id, doctor_id } =
      data as unknown as FetchConsultationDatesData;

    const mode = flow_mode === 'reschedule' ? 'reschedule' : 'book';
    const excludeEventualityId =
      mode === 'reschedule' && typeof eventuality_id === 'string' && eventuality_id.trim()
        ? eventuality_id.trim()
        : undefined;

    if (mode === 'reschedule') {
      const rescheduleGate = await this.validateRescheduleGate(
        excludeEventualityId,
        contract_person_id,
      );
      if (rescheduleGate) return rescheduleGate;
    }

    const doctor = await this.doctorRepo.findOne({ where: { id: doctor_id } });
    if (
      !doctor ||
      !doctor.isActive ||
      doctor.isMedicalAuditor ||
      !doctor.canScheduleConsultations
    ) {
      return buildIdentificationErrorResponse(
        'Médico no disponible',
        'El médico seleccionado no se encuentra disponible para citas en este momento.',
      );
    }

    const fairness = await this.consultationFairnessService.getFairnessStatus(
      contract_person_id,
      excludeEventualityId,
    );
    if (!fairness.canBookNow) {
      const hint = fairness.nextOpeningDate
        ? ` Próxima fecha disponible: ${fairness.nextOpeningDate}.`
        : '';
      return buildIdentificationErrorResponse(
        'Límite de consultas alcanzado',
        `${fairness.blockedReason ?? 'No puedes agendar en este momento.'}${hint}`,
      );
    }

    const minDate = DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
    const maxDate = fairness.maxBookingDate >= minDate ? fairness.maxBookingDate : minDate;

    const availability = await this.consultationFairnessService.getEligibleAvailability({
      doctorId: doctor_id,
      contractPersonId: contract_person_id,
      startDate: minDate,
      endDate: maxDate,
      isMedicalFollowUp: false,
      excludeEventualityId,
    });

    const unavailableDates = extractUnavailableDates(availability.days);
    const hasAvailableDates = availability.eligibleSlotsCount > 0;
    const nextOpening = availability.nextOpeningDate ?? '';

    const availabilityNotice = hasAvailableDates
      ? 'Selecciona una fecha habilitada en el calendario para ver sus horarios disponibles.'
      : nextOpening
        ? `Este médico no tiene cupos disponibles en tu horizonte actual. Próxima apertura estimada: ${nextOpening}.`
        : 'Este médico no tiene cupos disponibles dentro de tu horizonte permitido.';

    return {
      screen: 'SCREEN_CONSULTATION_DATE',
      data: {
        doctor_name: `Dr(a). ${doctor.firstName} ${doctor.lastName} — ${doctor.specialty}`,
        fairness_summary: `Horizonte permitido: hasta ${maxDate} (${fairness.horizonDays} días).`,
        availability_notice: availabilityNotice,
        has_available_dates: hasAvailableDates,
        has_error: false,
        error_text: '',
        min_booking_date: minDate,
        max_booking_date: maxDate,
        unavailable_dates: unavailableDates,
        flow_mode: mode,
        eventuality_id: excludeEventualityId ?? '',
        contract_person_id,
        person_id,
        doctor_id,
      },
    };
  }

  private async validateRescheduleGate(
    eventualityId: string | undefined,
    contractPersonId: string,
  ): Promise<FlowResponse | null> {
    if (!eventualityId) {
      return buildIdentificationErrorResponse(
        'Cita no encontrada',
        'No se pudo identificar la cita a reagendar.',
      );
    }
    const appt = await this.eventualityRepo.findOne({
      where: { id: eventualityId },
      relations: { doctor: true, person: true },
    });
    if (
      !appt ||
      appt.contractPersonId !== contractPersonId ||
      appt.status !== EventualityStatus.SCHEDULED
    ) {
      return buildIdentificationErrorResponse(
        'Cita no disponible',
        'La cita seleccionada ya no se encuentra activa para reagendar.',
      );
    }
    const check = evaluateRescheduleWindow(
      appt.admissionDate,
      new Date(),
      DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
    );
    if (check.status === 'BLOCKED') {
      const formattedDate = appt.admissionDate
        ? formatCaracasAppointmentDateTime(appt.admissionDate)
        : '';
      const doctorLabel = appt.doctor
        ? `Dr(a). ${appt.doctor.firstName} ${appt.doctor.lastName} (${appt.doctor.specialty})`
        : 'Médico asignado';
      return {
        screen: 'SCREEN_CONSULTATION_MANAGE_EXISTING',
        data: {
          appointment_summary: `Cita #${appt.claimNumber} para ${appt.person?.name || 'Afiliado'} con ${doctorLabel} el ${formattedDate}.`,
          status_notice: `${check.reason} Si necesitas asistencia, comunícate con atención al cliente.`,
          can_reschedule: false,
          eventuality_id: appt.id,
          contract_person_id: contractPersonId,
          person_id: appt.personId,
          doctor_id: appt.doctorId ?? '',
        },
      };
    }
    return null;
  }
}
