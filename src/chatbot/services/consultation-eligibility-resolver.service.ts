import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, In, MoreThan, Repository } from 'typeorm';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson, PersonRole } from '../../contracts/entities/contract-person.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import {
  DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
  evaluateRescheduleWindow,
} from '../../eventualities/helpers/consultation-reschedule.helper';
import { ConsultationFairnessService } from '../../eventualities/services/consultation-fairness.service';
import { PlanService } from '../../plans/entities/plan-service.entity';
import {
  buildCoveredSpecialtyOptions,
  filterDoctorsByPlanCoverage,
  formatCaracasAppointmentDateTime,
} from '../helpers/consultation-flow.helper';
import type { FlowResponse } from '../interfaces/flow.interface';

export type AffiliateNextScreenResult =
  | { readonly status: 'READY'; readonly ok: true; readonly response: FlowResponse }
  | {
      readonly status: 'BLOCKED';
      readonly ok: false;
      readonly title: string;
      readonly message: string;
    };

@Injectable()
export class ConsultationEligibilityResolverService {
  constructor(
    @InjectRepository(ContractPerson)
    private readonly cpRepo: Repository<ContractPerson>,
    @InjectRepository(Doctor)
    private readonly doctorRepo: Repository<Doctor>,
    @InjectRepository(Eventuality)
    private readonly eventualityRepo: Repository<Eventuality>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  async findActiveFutureAppointment(contractPersonId: string): Promise<Eventuality | null> {
    return this.eventualityRepo.findOne({
      where: {
        contractPersonId,
        type: EventualityType.CONSULTATION,
        status: EventualityStatus.SCHEDULED,
        admissionDate: MoreThan(new Date()),
      },
      relations: { doctor: true, person: true },
      order: { admissionDate: 'ASC' },
    });
  }

  async resolveCoveredDoctorsForAffiliate(
    cp: ContractPerson,
    specialtyFilter?: string,
  ): Promise<Doctor[]> {
    const cleanSpec = typeof specialtyFilter === 'string' ? specialtyFilter.trim() : '';
    const doctors = await this.doctorRepo.find({
      where: {
        isActive: true,
        isMedicalAuditor: false,
        canScheduleConsultations: true,
        ...(cleanSpec ? { specialty: ILike(cleanSpec) } : {}),
      },
      relations: { defaultMedicalService: true },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });

    const serviceIds = doctors
      .map((d) => d.defaultMedicalServiceId)
      .filter((id): id is string => Boolean(id));
    if (serviceIds.length === 0) return doctors;

    const effectivePlan = cp.plan ?? cp.person?.plan ?? null;
    if (!effectivePlan) return doctors.filter((d) => !d.defaultMedicalServiceId);

    const [planServices, exclusions] = await Promise.all([
      this.cpRepo.manager.getRepository(PlanService).find({
        where: { planId: effectivePlan.id, medicalServiceId: In(serviceIds) },
      }),
      this.cpRepo.manager
        .getRepository(ContractPersonExclusion)
        .find({ where: { contractPersonId: cp.id } }),
    ]);
    return filterDoctorsByPlanCoverage(cp, doctors, effectivePlan.name, planServices, exclusions);
  }

  async buildAffiliateNextScreen(cp: ContractPerson): Promise<AffiliateNextScreenResult> {
    const activeAppt = await this.findActiveFutureAppointment(cp.id);
    if (activeAppt && activeAppt.doctorId) {
      return {
        status: 'READY',
        ok: true,
        response: this.buildManageExistingResponse(cp, activeAppt),
      };
    }

    const fairness = await this.consultationFairnessService.getFairnessStatus(cp.id);
    if (!fairness.canBookNow) {
      const hint = fairness.nextOpeningDate
        ? ` Próxima fecha disponible: ${fairness.nextOpeningDate}.`
        : '';
      return {
        status: 'BLOCKED',
        ok: false,
        title: 'Límite de consultas alcanzado',
        message: `${fairness.blockedReason ?? 'No puedes agendar en este momento.'}${hint}`,
      };
    }

    const coveredDoctors = await this.resolveCoveredDoctorsForAffiliate(cp);
    const specialties = buildCoveredSpecialtyOptions(coveredDoctors);
    if (specialties.length === 0) {
      return {
        status: 'BLOCKED',
        ok: false,
        title: 'Sin especialidades disponibles',
        message:
          'Tu plan actual no posee especialidades médicas habilitadas para agendar por WhatsApp.',
      };
    }

    const roleLabel = cp.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado';
    const planName = cp.plan?.name ?? cp.person?.plan?.name ?? 'Plan SIRCA';

    return {
      status: 'READY',
      ok: true,
      response: {
        screen: 'SCREEN_CONSULTATION_SPECIALTY',
        data: {
          specialties,
          affiliate_summary: `${cp.person?.name || 'Afiliado'} (${roleLabel}) • ${planName}`,
          fairness_summary: `Horizonte disponible: hasta ${fairness.maxBookingDate} (${fairness.horizonDays} días).`,
          has_error: false,
          error_text: '',
          contract_person_id: cp.id,
          person_id: cp.person.id,
        },
      },
    };
  }

  private buildManageExistingResponse(cp: ContractPerson, appt: Eventuality): FlowResponse {
    const windowCheck = evaluateRescheduleWindow(
      appt.admissionDate,
      new Date(),
      DEFAULT_WHATSAPP_RESCHEDULE_MIN_HOURS,
    );
    const formattedDate = appt.admissionDate
      ? formatCaracasAppointmentDateTime(appt.admissionDate)
      : 'Por confirmar';
    const doctorLabel = appt.doctor
      ? `Dr(a). ${appt.doctor.firstName} ${appt.doctor.lastName} (${appt.doctor.specialty})`
      : 'Médico asignado';

    const statusNotice =
      windowCheck.status === 'ALLOWED'
        ? 'Puedes reagendar esta cita manteniendo el mismo médico hasta 24 horas antes de la hora programada.'
        : `${windowCheck.reason} Si necesitas asistencia, comunícate con atención al cliente.`;

    return {
      screen: 'SCREEN_CONSULTATION_MANAGE_EXISTING',
      data: {
        appointment_summary:
          `Cita #${appt.claimNumber} para ${cp.person?.name || 'Afiliado'} con ${doctorLabel} ` +
          `el ${formattedDate}.`,
        status_notice: statusNotice,
        can_reschedule: windowCheck.canReschedule,
        eventuality_id: appt.id,
        contract_person_id: cp.id,
        person_id: cp.person.id,
        doctor_id: appt.doctorId,
      },
    };
  }
}
