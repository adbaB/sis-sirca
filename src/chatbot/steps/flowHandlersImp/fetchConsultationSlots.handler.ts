import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { BookingPool } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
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
      (!dataAction && payload.screen === 'SCREEN_CONSULTATION_DOCTOR_DATE')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { contract_person_id, person_id, doctor_id, consultation_date } =
      data as unknown as FetchConsultationSlotsData;

    if (!contract_person_id || !doctor_id || !consultation_date) {
      return this.err('Debe seleccionar un médico y una fecha válida.');
    }

    const doctor = await this.doctorRepo.findOne({ where: { id: doctor_id } });
    if (
      !doctor ||
      !doctor.isActive ||
      doctor.isMedicalAuditor ||
      !doctor.canScheduleConsultations
    ) {
      return this.err('El médico seleccionado no se encuentra disponible para citas.');
    }

    const availability = await this.consultationFairnessService.getEligibleAvailability({
      doctorId: doctor_id,
      contractPersonId: contract_person_id,
      startDate: consultation_date,
      endDate: consultation_date,
      isMedicalFollowUp: false,
    });

    const day = availability.days.find((d) => d.date === consultation_date) ?? availability.days[0];
    const eligibleSlots = (day?.slots ?? []).filter((s) => s.eligible);
    const mappedSlots = eligibleSlots.map((slot) => ({
      id: slot.isoDateTime,
      title: `${slot.startTime} - ${slot.endTime}`,
      description: slot.bookingPool === BookingPool.RESERVED ? 'Cupo Prioritario' : 'Cupo General',
    }));

    const hasSlots = mappedSlots.length > 0;
    const nextOpening = availability.nextOpeningDate ?? '';
    const availabilityMessage = hasSlots
      ? `Horarios disponibles para el ${consultation_date}:`
      : nextOpening
        ? `No hay cupos elegibles para el ${consultation_date}. Próxima fecha disponible: ${nextOpening}. Regresa para cambiar la fecha o médico.`
        : `No hay cupos disponibles para el ${consultation_date}. Regresa para elegir otra fecha o médico.`;

    return {
      screen: 'SCREEN_CONSULTATION_SLOT_CONFIRM',
      data: {
        slots: mappedSlots,
        has_slots: hasSlots,
        availability_message: availabilityMessage,
        next_opening_date: nextOpening,
        contract_person_id,
        person_id,
        doctor_id,
        doctor_name: `Dr(a). ${doctor.firstName} ${doctor.lastName} — ${doctor.specialty}`,
        consultation_date,
      },
    };
  }

  private err(error_message: string): FlowResponse {
    return { screen: 'SCREEN_CONSULTATION_DOCTOR_DATE', data: { error: true, error_message } };
  }
}
