import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AwsService } from '../../aws/aws.service';
import {
  getContextUser,
  registerPostCommitHook,
  resolveQueryRunner,
} from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { SaveApsConsultationDto } from '../dto/save-aps-consultation.dto';
import { UpdateMedicalReportDataDto } from '../dto/update-medical-report-data.dto';
import { UploadMedicalReportDto } from '../dto/upload-medical-report.dto';
import { Eventuality, EventualityStatus } from '../entities/eventuality.entity';
import {
  EventualityMedicalReport,
  MedicalReportExtractionStatus,
} from '../entities/eventuality-medical-report.entity';
import { EventualityTreatmentItem } from '../entities/eventuality-treatment-item.entity';
import {
  applyConsultationReportFields,
  applyExtractedMedicalReportResult,
  applyManualMedicalReportFields,
  EVENTUALITY_CLINICAL_RELATIONS,
  mapTreatmentItemPayloads,
} from '../helpers/eventuality-clinical-attention.helper';
import {
  applyReportPersistenceAndTransition,
  assertReportUploadAllowed,
  assertUserClinicalOwnership,
  syncPendingServiceRequests,
} from '../helpers/eventuality-clinical-persistence.helper';
import { EventualityOcrService } from './eventuality-ocr.service';

@Injectable()
export class EventualityClinicalAttentionService {
  private readonly logger = new Logger(EventualityClinicalAttentionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly awsService: AwsService,
    private readonly eventualityOcrService: EventualityOcrService,
  ) {}

  /**
   * Guarda o completa la evaluación clínica (APS o CONSULTATION) sin duplicar órdenes pendientes.
   */
  @Transactional()
  async saveApsConsultation(
    eventualityId: string,
    dto: SaveApsConsultationDto,
    userId: string,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({
      where: { id: eventualityId },
      relations: ['person', 'contractPerson'],
    });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', eventualityId);

    const user = await assertUserClinicalOwnership(
      em,
      userId,
      eventuality,
      'redactar o modificar consultas',
    );
    const doctorId = dto.doctorId || eventuality.doctorId || user?.doctorId || null;
    const doctor = doctorId
      ? await em.getRepository(Doctor).findOne({ where: { id: doctorId } })
      : null;

    const reportRepo = em.getRepository(EventualityMedicalReport);
    const report =
      (await reportRepo.findOne({ where: { eventualityId } })) ??
      reportRepo.create({ eventualityId });
    applyConsultationReportFields(report, eventuality.type, dto, doctor);
    await reportRepo.save(report);

    if (dto.treatmentItems !== undefined) {
      const itemRepo = em.getRepository(EventualityTreatmentItem);
      await itemRepo.delete({ eventualityId });
      const payloads = mapTreatmentItemPayloads(eventualityId, dto);
      if (payloads.length > 0) await itemRepo.save(payloads.map((p) => itemRepo.create(p)));
    }
    await syncPendingServiceRequests(em, eventuality, doctor?.id ?? null, dto.serviceRequests);

    if (dto.completeConsultation) {
      eventuality.status = EventualityStatus.WAITING_INVOICE;
      eventuality.dischargeDate = new Date();
      if (doctor) eventuality.doctorId = doctor.id;
      await evtRepo.save(eventuality);
    } else if (doctor && !eventuality.doctorId) {
      eventuality.doctorId = doctor.id;
      await evtRepo.save(eventuality);
    }

    return (
      (await evtRepo.findOne({
        where: { id: eventualityId },
        relations: EVENTUALITY_CLINICAL_RELATIONS,
      })) ?? eventuality
    );
  }

  /**
   * Valida permisos/estado, sube el archivo a S3 FUERA de la transacción BD y luego persiste.
   */
  async uploadMedicalReport(
    id: string,
    dto: UploadMedicalReportDto,
    file?: Express.Multer.File,
    userId?: string,
  ): Promise<Eventuality> {
    const readEm = this.dataSource.manager;
    const eventuality = await readEm.getRepository(Eventuality).findOne({ where: { id } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', id);

    const effectiveUserId = userId ?? getContextUser()?.userId;
    if (effectiveUserId) {
      await assertUserClinicalOwnership(
        readEm,
        effectiveUserId,
        eventuality,
        'cargar informes médicos',
      );
    }
    assertReportUploadAllowed(eventuality);

    const uploadedReportUrl = file
      ? await this.awsService.uploadFile(
          file,
          'medical-reports',
          `report-${eventuality.claimNumber || eventuality.id}-${Date.now()}`,
        )
      : dto.medicalReportUrl;

    return this.persistMedicalReportUpload(id, dto, uploadedReportUrl, file);
  }

  @Transactional()
  async persistMedicalReportUpload(
    id: string,
    dto: UploadMedicalReportDto,
    uploadedReportUrl?: string,
    file?: Express.Multer.File,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({ where: { id } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', id);

    await applyReportPersistenceAndTransition(em, eventuality, dto, uploadedReportUrl);
    const savedEventuality = await evtRepo.save(eventuality);
    await syncPendingServiceRequests(
      em,
      savedEventuality,
      savedEventuality.doctorId ?? null,
      dto.serviceRequests,
    );

    const extractionSource = file ? file.buffer : savedEventuality.medicalReportUrl;
    if (extractionSource) {
      const reportRepo = em.getRepository(EventualityMedicalReport);
      const existing = await reportRepo.findOne({ where: { eventualityId: savedEventuality.id } });
      const report = existing
        ? Object.assign(existing, {
            status: MedicalReportExtractionStatus.PROCESSING,
            errorMessage: null,
          })
        : reportRepo.create({
            eventualityId: savedEventuality.id,
            status: MedicalReportExtractionStatus.PROCESSING,
            errorMessage: null,
          });
      savedEventuality.medicalReport = await reportRepo.save(report);
      registerPostCommitHook(() => {
        void this.extractMedicalReportInBackground(
          savedEventuality.id,
          extractionSource,
          file?.mimetype,
        );
      });
    }
    return savedEventuality;
  }

  /**
   * Edita manualmente los datos estructurados del informe médico validando ownership.
   */
  @Transactional()
  async updateMedicalReportData(
    id: string,
    dto: UpdateMedicalReportDataDto,
    userId?: string,
  ): Promise<EventualityMedicalReport> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({ where: { id } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', id);

    const effectiveUserId = userId ?? getContextUser()?.userId;
    if (effectiveUserId) {
      await assertUserClinicalOwnership(
        em,
        effectiveUserId,
        eventuality,
        'editar informes médicos',
      );
    }

    const reportRepo = em.getRepository(EventualityMedicalReport);
    const report =
      (await reportRepo.findOne({ where: { eventualityId: id } })) ??
      reportRepo.create({ eventualityId: id });
    applyManualMedicalReportFields(report, dto);

    if (dto.doctorId && !eventuality.doctorId) {
      eventuality.doctorId = dto.doctorId;
      await evtRepo.save(eventuality);
    }
    if (dto.medicalReportNotes !== undefined) {
      eventuality.medicalReportNotes = dto.medicalReportNotes;
      await evtRepo.save(eventuality);
    }

    report.status = MedicalReportExtractionStatus.EDITED;
    report.errorMessage = null;
    return reportRepo.save(report);
  }

  /**
   * Ejecuta la extracción de informe médico con IA en segundo plano.
   */
  async extractMedicalReportInBackground(
    eventualityId: string,
    source: string | Buffer,
    mimeType?: string,
  ): Promise<void> {
    const reportRepo = (this.dataSource.manager ?? this.dataSource).getRepository(
      EventualityMedicalReport,
    );
    try {
      const extracted = await this.eventualityOcrService.extractMedicalReportData(source, mimeType);
      const report =
        (await reportRepo.findOne({ where: { eventualityId } })) ??
        reportRepo.create({ eventualityId });
      applyExtractedMedicalReportResult(
        report,
        extracted as unknown as Record<string, string | null>,
      );
      await reportRepo.save(report);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Error OCR informe médico eventualityId=${eventualityId}`);
      const report = await reportRepo.findOne({ where: { eventualityId } });
      if (report && report.status !== MedicalReportExtractionStatus.EDITED) {
        report.status = MedicalReportExtractionStatus.FAILED;
        report.errorMessage = errMsg;
        await reportRepo.save(report);
      }
    }
  }
}
