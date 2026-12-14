import { EntityManager, IsNull } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { User } from '../../users/entities/user.entity';
import { SaveApsConsultationDto, ServiceRequestItemDto } from '../dto/save-aps-consultation.dto';
import { UpdateMedicalReportDataDto } from '../dto/update-medical-report-data.dto';
import { UploadMedicalReportDto } from '../dto/upload-medical-report.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import {
  EventualityMedicalReport,
  MedicalReportExtractionStatus,
} from '../entities/eventuality-medical-report.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { EventualityTreatmentItem } from '../entities/eventuality-treatment-item.entity';
import { tryAssignApsDefaultServiceOnClose } from './aps-default-service.helper';
import { assertDoctorClinicalAccess } from './consultation-ownership.helper';
import {
  filterNewPendingServiceRequests,
  mapTreatmentItemPayloads,
} from './eventuality-clinical-attention.helper';
import {
  hasOpenInterconsultationsInTx,
  syncInterconsultationsFromRequestsInTx,
  validateAndNormalizeApsServiceRequestsInTx,
} from './interconsultation-sync.helper';
import { validateAndNormalizeTreatmentItemsInTx } from './prescription-variant-guard.helper';

const UPLOAD_ALLOWED_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.CLINIC_PROCESS,
  EventualityStatus.SCHEDULED,
  EventualityStatus.WAITING_INVOICE,
  EventualityStatus.UNDER_ADMIN_REVIEW,
]);

const REPORT_NON_EDITABLE_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.PENDING_APPROVAL,
  EventualityStatus.CLOSED,
  EventualityStatus.REJECTED,
  EventualityStatus.CANCELLED,
]);

export function isClinicalReportEditable(status: EventualityStatus): boolean {
  return !REPORT_NON_EDITABLE_STATUSES.has(status);
}

export function assertReportEditAllowed(eventuality: Eventuality): void {
  if (!isClinicalReportEditable(eventuality.status)) {
    throw new InvalidDomainOperationException(
      `No es posible editar el informe médico cuando la eventualidad está en estado ${eventuality.status}.`,
    );
  }
}

export async function assertUserClinicalOwnership(
  em: EntityManager,
  userId: string,
  eventuality: Eventuality,
  action: string,
): Promise<User | null> {
  const user = await em.getRepository(User).findOne({
    where: { id: userId },
    relations: { doctor: true, role: { permissions: true } },
  });
  const userPermissions = user?.role?.permissions?.map((p) => p.name) ?? [];
  assertDoctorClinicalAccess({
    userPermissions,
    userDoctorId: user?.doctorId,
    isMedicalAuditor: user?.doctor?.isMedicalAuditor,
    eventuality,
    action,
  });
  return user;
}

export function assertReportUploadAllowed(eventuality: Eventuality): void {
  if (!UPLOAD_ALLOWED_STATUSES.has(eventuality.status)) {
    throw new InvalidDomainOperationException(
      `No se puede cargar informe médico en estado ${eventuality.status}.`,
    );
  }
}

export async function syncPendingServiceRequests(
  em: EntityManager,
  eventuality: Eventuality,
  doctorId: string | null,
  incoming?: readonly ServiceRequestItemDto[],
  interconsultationId: string | null = null,
): Promise<void> {
  if (incoming === undefined) return;
  const srRepo = em.getRepository(EventualityServiceRequest);
  const scopeWhere = {
    eventualityId: eventuality.id,
    interconsultationId: interconsultationId ?? IsNull(),
  };
  const existing = await srRepo.find({ where: scopeWhere });
  await srRepo.delete({ ...scopeWhere, status: ServiceRequestStatus.PENDING });
  const filtered = filterNewPendingServiceRequests(existing, incoming);
  const normalized = await validateAndNormalizeApsServiceRequestsInTx(
    em,
    eventuality.type,
    filtered,
  );

  const savedPending =
    normalized.length === 0
      ? []
      : await srRepo.save(
          normalized.map((sr) =>
            srRepo.create({
              eventualityId: eventuality.id,
              interconsultationId,
              personId: eventuality.personId,
              contractPersonId: eventuality.contractPersonId,
              doctorId,
              assignedDoctorId:
                sr.requestType === 'CONSULTATION' ? sr.assignedDoctorId || null : null,
              requestType: sr.requestType,
              status: ServiceRequestStatus.PENDING,
              medicalServiceId: sr.medicalServiceId || null,
              serviceName: sr.serviceName,
              specialty: sr.specialty || null,
              clinicalJustification: sr.clinicalJustification || null,
              priority: sr.priority || 'NORMAL',
            }),
          ),
        );

  if (interconsultationId === null) {
    await syncInterconsultationsFromRequestsInTx(em, eventuality, doctorId, savedPending);
  }
}

export async function applyReportPersistenceAndTransition(
  em: EntityManager,
  eventuality: Eventuality,
  dto: UploadMedicalReportDto,
  uploadedReportUrl?: string,
): Promise<void> {
  if (uploadedReportUrl) {
    eventuality.medicalReportUrl = uploadedReportUrl;
    if (!eventuality.dischargeDate) eventuality.dischargeDate = new Date();
  }
  if (dto.medicalReportNotes !== undefined) {
    eventuality.medicalReportNotes = dto.medicalReportNotes;
  }
  if (
    eventuality.status === EventualityStatus.CLINIC_PROCESS ||
    eventuality.status === EventualityStatus.SCHEDULED
  ) {
    if (!eventuality.dischargeDate) eventuality.dischargeDate = new Date();
    const detailsCount = await em.getRepository(EventualityExtractionDetail).count({
      where: { eventualityId: eventuality.id },
    });
    eventuality.status =
      detailsCount > 0 ? EventualityStatus.UNDER_ADMIN_REVIEW : EventualityStatus.WAITING_INVOICE;
  }
}

export async function upsertProcessingMedicalReportInTx(
  em: EntityManager,
  eventualityId: string,
): Promise<EventualityMedicalReport> {
  const reportRepo = em.getRepository(EventualityMedicalReport);
  const existing = await reportRepo.findOne({ where: { eventualityId } });
  const report = existing
    ? Object.assign(existing, {
        status: MedicalReportExtractionStatus.PROCESSING,
        errorMessage: null,
      })
    : reportRepo.create({
        eventualityId,
        status: MedicalReportExtractionStatus.PROCESSING,
        errorMessage: null,
      });
  return reportRepo.save(report);
}

export async function replaceConsultationTreatmentItemsInTx(
  em: EntityManager,
  eventualityId: string,
  dto: SaveApsConsultationDto,
  doctorId: string | null = null,
): Promise<EventualityTreatmentItem[]> {
  const itemRepo = em.getRepository(EventualityTreatmentItem);
  const normalizedItems = await validateAndNormalizeTreatmentItemsInTx(
    em,
    dto.treatmentItems ?? [],
  );
  await itemRepo.delete({ eventualityId, interconsultationId: IsNull() });
  const payloads = mapTreatmentItemPayloads(eventualityId, normalizedItems, {
    doctorId,
    interconsultationId: null,
  });
  if (payloads.length > 0) {
    await itemRepo.save(payloads.map((p) => itemRepo.create(p)));
  }
  return itemRepo.find({
    where: { eventualityId },
    order: { sortOrder: 'ASC', createdAt: 'ASC' },
  });
}

export async function applyConsultationOutcomeInTx(
  em: EntityManager,
  eventuality: Eventuality,
  dto: SaveApsConsultationDto,
  doctor: Doctor | null,
): Promise<void> {
  if (dto.completeConsultation) {
    const hasOpenIc =
      eventuality.type === EventualityType.APS &&
      (await hasOpenInterconsultationsInTx(em, eventuality.id));
    if (hasOpenIc) {
      eventuality.status = EventualityStatus.CLINIC_PROCESS;
    } else {
      eventuality.status = EventualityStatus.WAITING_INVOICE;
      eventuality.dischargeDate = new Date();
    }
    if (doctor) eventuality.doctorId = doctor.id;
    await tryAssignApsDefaultServiceOnClose(em, eventuality, doctor);
    await em.getRepository(Eventuality).save(eventuality);
  } else if (doctor && !eventuality.doctorId) {
    eventuality.doctorId = doctor.id;
    await em.getRepository(Eventuality).save(eventuality);
  }
}

export async function syncManualReportEventualityMetadataInTx(
  em: EntityManager,
  eventuality: Eventuality,
  dto: UpdateMedicalReportDataDto,
): Promise<void> {
  let dirty = false;
  if (dto.doctorId && !eventuality.doctorId) {
    eventuality.doctorId = dto.doctorId;
    dirty = true;
  }
  if (dto.medicalReportNotes !== undefined) {
    eventuality.medicalReportNotes = dto.medicalReportNotes;
    dirty = true;
  }
  if (dirty) {
    await em.getRepository(Eventuality).save(eventuality);
  }
}
