import { Injectable } from '@nestjs/common';
import { DateTime } from 'luxon';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { DoctorScheduleService } from '../../doctors/services/doctor-schedule.service';
import { User } from '../../users/entities/user.entity';
import {
  CancelConsultationDto,
  FindDoctorConsultationsCalendarDto,
  RescheduleConsultationDto,
  type RescheduleConsultationOptions,
} from '../dto/schedule-consultation.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityMedicalReport } from '../entities/eventuality-medical-report.entity';
import { BookingChannel } from '../enums/consultation-fairness.enum';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';
import { queryDoctorConsultationsCalendar } from '../helpers/consultation-artifacts.helper';
import { assertDoctorClinicalAccess } from '../helpers/consultation-ownership.helper';
import { evaluateRescheduleWindow } from '../helpers/consultation-reschedule.helper';
import { ConsultationFairnessService } from './consultation-fairness.service';

@Injectable()
export class EventualityConsultationLifecycleService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly doctorScheduleService: DoctorScheduleService,
    private readonly consultationFairnessService: ConsultationFairnessService,
  ) {}

  @Transactional()
  async rescheduleConsultation(
    id: string,
    dto: RescheduleConsultationDto,
    userId?: string,
    options?: RescheduleConsultationOptions,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({
      where: { id },
      relations: { person: true, doctor: true },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad de consulta', id);
    await this.assertNotAuditor(em, userId, eventuality, 'reprogramar citas');

    if (eventuality.status !== EventualityStatus.SCHEDULED) {
      throw new InvalidDomainOperationException(
        `Solo se pueden reprogramar consultas en estado SCHEDULED (actual: ${eventuality.status}).`,
      );
    }
    if (
      options?.expectedContractPersonId &&
      eventuality.contractPersonId !== options.expectedContractPersonId
    ) {
      throw new InvalidDomainOperationException(
        'La cita indicada no corresponde al afiliado seleccionado.',
      );
    }
    if (options?.minHoursBefore !== undefined) {
      const windowCheck = evaluateRescheduleWindow(
        eventuality.admissionDate,
        new Date(),
        options.minHoursBefore,
      );
      if (windowCheck.status === 'BLOCKED') {
        throw new InvalidDomainOperationException(windowCheck.reason);
      }
    }

    const targetDoctorId = dto.doctorId || eventuality.doctorId;
    if (!targetDoctorId)
      throw new InvalidDomainOperationException('La consulta debe tener un médico asignado.');
    const doctor = await this.validateEligibleDoctor(em, targetDoctorId);

    if (options?.enforceFairness) {
      const fairness = await this.consultationFairnessService.acquireLockAndEvaluate(em, {
        contractPersonId: eventuality.contractPersonId,
        doctor,
        scheduledAt: dto.scheduledAt,
        bookingChannel: options.bookingChannel ?? BookingChannel.WHATSAPP,
        isMedicalFollowUp: Boolean(eventuality.isMedicalFollowUp),
        excludeEventualityId: id,
      });
      eventuality.bookingPool = fairness.bookingPool;
      eventuality.priorityTier = fairness.priorityTier;
    }

    await this.validateDoctorSlot(doctor, dto.scheduledAt, id);
    const newDate = new Date(dto.scheduledAt);
    eventuality.doctorId = doctor.id;
    eventuality.admissionDate = newDate;
    if (dto.notes) eventuality.notes = dto.notes;

    const reportRepo = em.getRepository(EventualityMedicalReport);
    const report = await reportRepo.findOne({ where: { eventualityId: id } });
    if (report) {
      const dtCaracas = DateTime.fromJSDate(newDate).setZone(CARACAS_ZONE);
      report.reportDate = dtCaracas.toFormat('yyyy-MM-dd');
      report.reportTime = dtCaracas.toFormat('HH:mm');
      report.doctorId = doctor.id;
      await reportRepo.save(report);
    }
    const saved = await evtRepo.save(eventuality);
    saved.person = eventuality.person;
    saved.doctor = doctor;
    return saved;
  }

  @Transactional()
  async cancelConsultation(
    id: string,
    dto: CancelConsultationDto,
    userId?: string,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({ where: { id } });
    await this.assertNotAuditor(em, userId, eventuality, 'reprogramar ni cancelar citas');
    if (!eventuality) throw new EntityNotFoundException('Eventualidad de consulta', id);
    if (eventuality.status !== EventualityStatus.SCHEDULED) {
      throw new InvalidDomainOperationException(
        `Solo se pueden cancelar consultas agendadas en estado SCHEDULED (actual: ${eventuality.status}).`,
      );
    }

    const reserved = Number(eventuality.reservedCoverageAmount || 0);
    if (reserved > 0) {
      await this.coveragePeriodService.updateLockedCoverageAmount(
        eventuality.coveragePeriodId,
        reserved,
        0,
        em,
      );
    }
    eventuality.reservedCoverageAmount = 0;
    eventuality.totalCoverageDeducted = 0;
    eventuality.status = EventualityStatus.CANCELLED;
    eventuality.rejectionReason = dto.reason || 'Cita cancelada antes de la atención médica.';
    eventuality.closedAt = new Date();
    return evtRepo.save(eventuality);
  }

  async getDoctorConsultationsCalendar(
    userId: string | undefined,
    query: FindDoctorConsultationsCalendarDto,
  ) {
    return queryDoctorConsultationsCalendar(this.dataSource, userId, query);
  }

  async assertNotAuditor(
    em: EntityManager,
    userId: string | undefined,
    eventuality: Eventuality | null,
    action: string,
  ): Promise<void> {
    if (!userId) return;
    const user = await em.getRepository(User).findOne({
      where: { id: userId },
      relations: { doctor: true, role: { permissions: true } },
    });
    const userPermissions = user?.role?.permissions?.map((p) => p.name) || [];
    assertDoctorClinicalAccess({
      userPermissions,
      userDoctorId: user?.doctorId,
      isMedicalAuditor: user?.doctor?.isMedicalAuditor,
      eventuality: eventuality ?? { type: EventualityType.CONSULTATION, doctorId: null },
      action,
    });
  }

  private async validateEligibleDoctor(em: EntityManager, doctorId: string): Promise<Doctor> {
    const doctor = await em.getRepository(Doctor).findOne({ where: { id: doctorId } });
    if (!doctor || !doctor.isActive) throw new EntityNotFoundException('Médico activo', doctorId);
    if (doctor.isMedicalAuditor) {
      throw new InvalidDomainOperationException(
        'No se pueden agendar consultas a un médico con perfil de auditor.',
      );
    }
    if (doctor.canScheduleConsultations === false) {
      throw new InvalidDomainOperationException(
        'El médico seleccionado no está habilitado para agendar citas programadas.',
      );
    }
    return doctor;
  }

  private async validateDoctorSlot(
    doctor: Doctor,
    scheduledAt: string,
    excludeId?: string,
  ): Promise<void> {
    const check = await this.doctorScheduleService.validateSlotForDoctor({
      doctor,
      scheduledAt,
      excludeEventualityId: excludeId,
    });
    if (!check.valid)
      throw new InvalidDomainOperationException(check.reason || 'Turno no disponible.');
  }
}
