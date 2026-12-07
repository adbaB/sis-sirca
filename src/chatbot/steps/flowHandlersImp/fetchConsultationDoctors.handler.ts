import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { ILike, In, Repository } from 'typeorm';
import { CARACAS_ZONE } from '../../../common/utils/date.util';
import { ContractPersonExclusion } from '../../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { PlanService } from '../../../plans/entities/plan-service.entity';
import { filterDoctorsByPlanCoverage } from '../../helpers/consultation-flow.helper';
import {
  FetchConsultationDoctorsData,
  FlowDecryptedPayload,
  FlowResponse,
} from '../../interfaces/flow.interface';
import { FlowActionHandler } from '../flow-handler.interface';

@Injectable()
export class FetchConsultationDoctorsHandler implements FlowActionHandler {
  constructor(
    @InjectRepository(ContractPerson) private readonly cpRepo: Repository<ContractPerson>,
    @InjectRepository(Doctor) private readonly doctorRepo: Repository<Doctor>,
    @Inject(forwardRef(() => ConsultationFairnessService))
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  canHandle(payload: FlowDecryptedPayload): boolean {
    const dataAction = payload.data?.action;
    return (
      dataAction === 'fetch_consultation_doctors' ||
      (!dataAction && payload.screen === 'SCREEN_CONSULTATION_BENEFICIARY')
    );
  }

  async handle(data: Record<string, unknown>): Promise<FlowResponse> {
    const { contract_person_id, specialty } = data as unknown as FetchConsultationDoctorsData;
    if (!contract_person_id) return this.err('Debe seleccionar un afiliado.');

    const cp = await this.cpRepo.findOne({
      where: { id: contract_person_id },
      relations: { contract: true, plan: true, person: { plan: true } },
    });
    if (!cp || cp.contract?.status !== ContractStatus.ACTIVE) {
      return this.err('El afiliado seleccionado no pertenece a un contrato activo.');
    }

    const fairness = await this.consultationFairnessService.getFairnessStatus(cp.id);
    if (!fairness.canBookNow) {
      const hint = fairness.nextOpeningDate
        ? ` Próxima fecha disponible: ${fairness.nextOpeningDate}.`
        : '';
      return this.err(`${fairness.blockedReason ?? 'No puedes agendar en este momento.'}${hint}`);
    }

    const cleanSpec = typeof specialty === 'string' ? specialty.trim() : '';
    const doctors = await this.doctorRepo.find({
      where: {
        isActive: true,
        isMedicalAuditor: false,
        canScheduleConsultations: true,
        ...(cleanSpec && cleanSpec !== 'ALL' ? { specialty: ILike(`%${cleanSpec}%`) } : {}),
      },
      relations: { defaultMedicalService: true },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });

    const eligible = await this.resolveEligibleDoctors(cp, doctors);
    if (eligible.length === 0) {
      return this.err('No hay médicos disponibles cubiertos por tu plan para esa especialidad.');
    }

    const minDate = DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
    return {
      screen: 'SCREEN_CONSULTATION_DOCTOR_DATE',
      data: {
        doctors: eligible.map((d) => ({
          id: d.id,
          title: `Dr(a). ${d.firstName} ${d.lastName}`.slice(0, 30),
          description: d.specialty,
        })),
        contract_person_id: cp.id,
        person_id: cp.person.id,
        min_booking_date: minDate,
        max_booking_date: fairness.maxBookingDate,
        fairness_summary: `Horizonte permitido: hasta ${fairness.maxBookingDate} (${fairness.horizonDays} días).`,
      },
    };
  }

  private async resolveEligibleDoctors(cp: ContractPerson, doctors: Doctor[]): Promise<Doctor[]> {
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

  private err(error_message: string): FlowResponse {
    return { screen: 'SCREEN_CONSULTATION_BENEFICIARY', data: { error: true, error_message } };
  }
}
