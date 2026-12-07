import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { ScheduleConsultationDto } from '../dto/schedule-consultation.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityConsultationService } from './eventuality-consultation.service';
import { EventualityStudyService } from './eventuality-study.service';

@Injectable()
export class EventualityBookingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly consultationService: EventualityConsultationService,
    private readonly studyService: EventualityStudyService,
  ) {}

  /**
   * Agenda una consulta médica y, si se indican estudios u órdenes de estudio,
   * crea atómicamente la eventualidad hija `STUDY` dentro de la misma transacción.
   */
  @Transactional()
  async scheduleConsultationWithOptionalStudies(
    dto: ScheduleConsultationDto,
  ): Promise<Eventuality> {
    const consultation = await this.consultationService.scheduleConsultation(dto);
    const hasStudies = Boolean(
      dto.studyMedicalServiceIds?.length || dto.studyServiceRequestIds?.length,
    );
    if (!hasStudies) {
      return consultation;
    }

    const childStudy = await this.studyService.createStudyLinkedToConsultation({
      personId: dto.personId,
      contractPersonId: dto.contractPersonId,
      parentEventualityId: consultation.id,
      medicalServiceIds: dto.studyMedicalServiceIds,
      serviceRequestIds: dto.studyServiceRequestIds,
      clinicName: dto.studyClinicName || dto.clinicName || 'Centro de Diagnóstico / Laboratorio',
      notes: dto.studyNotes || dto.notes,
      admissionDate: dto.scheduledAt,
      overrideFrequencyLimit: dto.overrideFrequencyLimit,
      frequencyOverrideReason: dto.frequencyOverrideReason,
    });

    consultation.childEventualities = [childStudy];
    return consultation;
  }
}
