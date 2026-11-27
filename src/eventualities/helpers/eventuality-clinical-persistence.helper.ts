import { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { User } from '../../users/entities/user.entity';
import { ServiceRequestItemDto } from '../dto/save-aps-consultation.dto';
import { UploadMedicalReportDto } from '../dto/upload-medical-report.dto';
import { Eventuality, EventualityStatus } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { assertDoctorClinicalAccess } from './consultation-ownership.helper';
import { filterNewPendingServiceRequests } from './eventuality-clinical-attention.helper';

const UPLOAD_ALLOWED_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.CLINIC_PROCESS,
  EventualityStatus.SCHEDULED,
  EventualityStatus.WAITING_INVOICE,
  EventualityStatus.UNDER_ADMIN_REVIEW,
]);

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
): Promise<void> {
  if (incoming === undefined) return;
  const srRepo = em.getRepository(EventualityServiceRequest);
  const existing = await srRepo.find({ where: { eventualityId: eventuality.id } });
  await srRepo.delete({ eventualityId: eventuality.id, status: ServiceRequestStatus.PENDING });
  const filtered = filterNewPendingServiceRequests(existing, incoming);
  if (filtered.length === 0) return;

  await srRepo.save(
    filtered.map((sr) =>
      srRepo.create({
        eventualityId: eventuality.id,
        personId: eventuality.personId,
        contractPersonId: eventuality.contractPersonId,
        doctorId,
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
