import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Repository } from 'typeorm';
import { CARACAS_ZONE } from '../../../common/utils/date.util';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { BookingPool } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import {
  buildIdentificationErrorResponse,
  extractUnavailableDates,
} from '../../helpers/consultation-flow.helper';
import {
  FetchConsultationSlotsData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationSlotsHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(Doctor) private readonly doctorRepo: Repository<Doctor>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const dataAction = payload.data?.action;
    return (
      dataAction === 'fetch_consultation_slots' ||
      (!dataAction && payload.screen === 'SCREEN_CONSULTATION_DATE')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const {
      flow_mode,
      eventuality_id,
      contract_person_id,
      person_id,
      doctor_id,
      consultation_date,
    } = data as unknown as FetchConsultationSlotsData;

    const mode = flow_mode === 'reschedule' ? 'reschedule' : 'book';
    const excludeEventualityId =
      mode === 'reschedule' && typeof eventuality_id === 'string' && eventuality_id.trim()
        ? eventuality_id.trim()
        : undefined;

    if (!contract_person_id || !doctor_id || !consultation_date) {
      return buildIdentificationErrorResponse(
        'Datos incompletos',
        'Debe seleccionar un médico y una fecha válida para ver los horarios.',
      );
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
        'El médico seleccionado no se encuentra disponible para citas.',
      );
    }

    const availability = await this.consultationFairnessService.getEligibleAvailability({
      doctorId: doctor_id,
      contractPersonId: contract_person_id,
      startDate: consultation_date,
      endDate: consultation_date,
      isMedicalFollowUp: false,
      excludeEventualityId,
    });

    const day = availability.days.find((d) => d.date === consultation_date) ?? availability.days[0];
    const eligibleSlots = (day?.slots ?? []).filter((s) => s.eligible);
    const mappedSlots = eligibleSlots.map((slot) => ({
      id: slot.isoDateTime,
      title: `${slot.startTime} - ${slot.endTime}`,
      description: slot.bookingPool === BookingPool.RESERVED ? 'Cupo Prioritario' : 'Cupo General',
    }));

    const doctorName = `Dr(a). ${doctor.firstName} ${doctor.lastName} — ${doctor.specialty}`;

    if (mappedSlots.length === 0) {
      return this.returnToDateScreenWithError(
        doctorName,
        doctor_id,
        contract_person_id,
        person_id,
        mode,
        excludeEventualityId,
        consultation_date,
      );
    }

    const isReschedule = mode === 'reschedule';
    return {
      screen: 'SCREEN_CONSULTATION_SLOT_CONFIRM',
      data: {
        slots: mappedSlots,
        doctor_name: doctorName,
        consultation_date_label: `Fecha seleccionada: ${consultation_date}`,
        action_title: isReschedule ? 'Confirma tu Reagendamiento' : 'Confirma tu Consulta',
        submit_label: isReschedule ? 'Confirmar reagendamiento' : 'Confirmar cita',
        flow_mode: mode,
        eventuality_id: excludeEventualityId ?? '',
        contract_person_id,
        person_id,
        doctor_id,
      },
    };
  }

  private async returnToDateScreenWithError(
    doctorName: string,
    doctorId: string,
    contractPersonId: string,
    personId: string,
    flowMode: 'book' | 'reschedule',
    excludeEventualityId: string | undefined,
    selectedDate: string,
  ): Promise<FlowResponse> {
    const fairness = await this.consultationFairnessService.getFairnessStatus(
      contractPersonId,
      excludeEventualityId,
    );
    const minDate = DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
    const maxDate = fairness.maxBookingDate >= minDate ? fairness.maxBookingDate : minDate;
    const rangeAvailability = await this.consultationFairnessService.getEligibleAvailability({
      doctorId,
      contractPersonId,
      startDate: minDate,
      endDate: maxDate,
      isMedicalFollowUp: false,
      excludeEventualityId,
    });
    const hasAvailableDates = rangeAvailability.eligibleSlotsCount > 0;

    return {
      screen: 'SCREEN_CONSULTATION_DATE',
      data: {
        doctor_name: doctorName,
        fairness_summary: `Horizonte permitido: hasta ${maxDate} (${fairness.horizonDays} días).`,
        availability_notice: hasAvailableDates
          ? 'Selecciona otra fecha habilitada en el calendario.'
          : 'No hay cupos disponibles dentro de tu horizonte permitido.',
        has_available_dates: hasAvailableDates,
        has_error: true,
        error_text: `No quedaron cupos disponibles para el ${selectedDate}. Por favor elige otra fecha.`,
        min_booking_date: minDate,
        max_booking_date: maxDate,
        unavailable_dates: extractUnavailableDates(rangeAvailability.days),
        flow_mode: flowMode,
        eventuality_id: excludeEventualityId ?? '',
        contract_person_id: contractPersonId,
        person_id: personId,
        doctor_id: doctorId,
      },
    };
  }
}
