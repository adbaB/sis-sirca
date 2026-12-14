import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { registerPostCommitHook, resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { NursingOrdersCommandService } from '../../nursing/services/nursing-orders-command.service';
import { User } from '../../users/entities/user.entity';
import { QueryDoctorInterconsultationsDto } from '../dto/query-doctor-interconsultations.dto';
import { SaveInterconsultationDto } from '../dto/save-interconsultation.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';
import { EVENTUALITY_CLINICAL_RELATIONS } from '../helpers/eventuality-clinical-attention.helper';
import {
  assertReportEditAllowed,
  syncPendingServiceRequests,
} from '../helpers/eventuality-clinical-persistence.helper';
import {
  applyInterconsultationReportFields,
  assertDoctorCanAttendInterconsultation,
} from '../helpers/interconsultation.helper';
import {
  finalizeInterconsultationDischargeInTx,
  replaceInterconsultationTreatmentsInTx,
} from '../helpers/interconsultation-tx.helper';
import { EventualityQueueService } from './eventuality-queue.service';

@Injectable()
export class EventualityInterconsultationService {
  private readonly logger = new Logger(EventualityInterconsultationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly eventualityQueueService: EventualityQueueService,
    @Optional()
    private readonly nursingOrdersCommandService?: NursingOrdersCommandService,
  ) {}

  private async loadUserClinicalContext(em: EntityManager, userId: string) {
    const user = await em.getRepository(User).findOne({
      where: { id: userId },
      relations: { doctor: true, role: { permissions: true } },
    });
    const permissions = user?.role?.permissions?.map((p) => p.name) ?? [];
    return {
      doctorId: user?.doctorId ?? null,
      isMedicalAuditor: Boolean(user?.doctor?.isMedicalAuditor),
      permissions,
    };
  }

  /** Lista las interconsultas asignadas al médico autenticado (o todas para auditor/admin). */
  async findForDoctor(userId: string, query: QueryDoctorInterconsultationsDto) {
    const em = this.dataSource.manager;
    const ctx = await this.loadUserClinicalContext(em, userId);
    const hasGlobalRead =
      ctx.isMedicalAuditor ||
      ctx.permissions.includes('audit:medical') ||
      ctx.permissions.includes('manage:eventualities');

    const qb = em
      .getRepository(EventualityInterconsultation)
      .createQueryBuilder('ic')
      .leftJoinAndSelect('ic.eventuality', 'e')
      .leftJoinAndSelect('e.person', 'p')
      .leftJoinAndSelect('e.contractPerson', 'cp')
      .leftJoinAndSelect('cp.contract', 'c')
      .leftJoinAndSelect('cp.plan', 'plan')
      .leftJoinAndSelect('e.medicalReport', 'mr')
      .leftJoinAndSelect('ic.requestingDoctor', 'reqDoc')
      .leftJoinAndSelect('ic.assignedDoctor', 'assDoc')
      .orderBy('ic.createdAt', 'DESC');

    if (!hasGlobalRead) {
      if (!ctx.doctorId) {
        const page = query.page ?? 1;
        const limit = query.limit ?? 10;
        return {
          data: [],
          meta: {
            totalItems: 0,
            itemCount: 0,
            itemsPerPage: limit,
            totalPages: 0,
            currentPage: page,
          },
        };
      }
      qb.andWhere('ic.assignedDoctorId = :doctorId', { doctorId: ctx.doctorId });
    }

    const filter = query.status ?? 'OPEN';
    if (filter === 'OPEN') {
      qb.andWhere('ic.status IN (:...statuses)', {
        statuses: [InterconsultationStatus.PENDING, InterconsultationStatus.IN_PROGRESS],
      });
    } else if (filter !== 'ALL') {
      qb.andWhere('ic.status = :status', { status: filter });
    }

    return paginateQueryBuilder(qb, query);
  }

  /** Marca una interconsulta PENDING como IN_PROGRESS al iniciar su atención. */
  @Transactional()
  async startInterconsultation(
    interconsultationId: string,
    userId: string,
  ): Promise<EventualityInterconsultation> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const icRepo = em.getRepository(EventualityInterconsultation);
    const ic = await icRepo.findOne({ where: { id: interconsultationId } });
    if (!ic) throw new EntityNotFoundException('Interconsulta', interconsultationId);

    const ctx = await this.loadUserClinicalContext(em, userId);
    assertDoctorCanAttendInterconsultation({
      interconsultation: ic,
      userDoctorId: ctx.doctorId,
      userPermissions: ctx.permissions,
      isMedicalAuditor: ctx.isMedicalAuditor,
    });

    if (ic.status === InterconsultationStatus.PENDING) {
      ic.status = InterconsultationStatus.IN_PROGRESS;
      ic.startedAt = ic.startedAt ?? new Date();
      return icRepo.save(ic);
    }
    return ic;
  }

  /** Guarda borrador o finaliza el informe de egreso de una interconsulta en la misma eventualidad. */
  @Transactional()
  async saveInterconsultation(
    eventualityId: string,
    interconsultationId: string,
    dto: SaveInterconsultationDto,
    userId: string,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({
      where: { id: eventualityId },
      relations: { person: true, contractPerson: true },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', eventualityId);
    assertReportEditAllowed(eventuality);

    const icRepo = em.getRepository(EventualityInterconsultation);
    const ic = await icRepo.findOne({ where: { id: interconsultationId, eventualityId } });
    if (!ic) throw new EntityNotFoundException('Interconsulta', interconsultationId);

    const ctx = await this.loadUserClinicalContext(em, userId);
    assertDoctorCanAttendInterconsultation({
      interconsultation: ic,
      userDoctorId: ctx.doctorId,
      userPermissions: ctx.permissions,
      isMedicalAuditor: ctx.isMedicalAuditor,
    });

    if (dto.completeInterconsultation && !(dto.primaryCie10Code || ic.primaryCie10Code)) {
      throw new InvalidDomainOperationException(
        'Debes seleccionar un Diagnóstico Principal (CIE-10) para finalizar la interconsulta.',
      );
    }

    const doctor = await em.getRepository(Doctor).findOne({
      where: { id: ctx.doctorId ?? ic.assignedDoctorId },
    });
    applyInterconsultationReportFields(ic, dto, doctor);
    await icRepo.save(ic);

    if (dto.serviceRequests !== undefined) {
      await syncPendingServiceRequests(
        em,
        eventuality,
        doctor?.id ?? ic.assignedDoctorId,
        dto.serviceRequests,
        ic.id,
      );
    }

    if (dto.treatmentItems !== undefined) {
      await replaceInterconsultationTreatmentsInTx(
        em,
        eventuality,
        ic,
        dto,
        userId,
        this.nursingOrdersCommandService,
      );
    }

    if (dto.completeInterconsultation) {
      const closedEventuality = await finalizeInterconsultationDischargeInTx(
        em,
        eventuality,
        ic,
        doctor,
      );
      if (closedEventuality && eventuality.type === EventualityType.APS) {
        registerPostCommitHook(() => {
          this.eventualityQueueService.emitQueueUpdated({
            action: 'ATTENDED',
            eventualityId: eventuality.id,
            queueNumber: eventuality.queueNumber ?? null,
          });
        });
      }
    }

    this.logger.log(
      `Interconsulta guardada eventualityId=${eventualityId} interconsultationId=${interconsultationId}`,
    );

    return (
      (await evtRepo.findOne({
        where: { id: eventualityId },
        relations: EVENTUALITY_CLINICAL_RELATIONS,
      })) ?? eventuality
    );
  }
}
