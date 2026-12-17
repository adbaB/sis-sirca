import { Doctor } from '../../doctors/entities/doctor.entity';
import { SaveApsConsultationDto, ServiceRequestItemDto } from '../dto/save-aps-consultation.dto';
import { UpdateMedicalReportDataDto } from '../dto/update-medical-report-data.dto';
import { EventualityType } from '../entities/eventuality.entity';
import {
  EventualityMedicalReport,
  MedicalReportExtractionStatus,
} from '../entities/eventuality-medical-report.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import {
  EventualityTreatmentItem,
  TreatmentApplicationMode,
} from '../entities/eventuality-treatment-item.entity';

export const EVENTUALITY_CLINICAL_RELATIONS = [
  'person',
  'contractPerson',
  'contractPerson.contract',
  'contractPerson.plan',
  'coveragePeriod',
  'extractionDetails',
  'medicalReport',
  'movements',
  'providerInvoices',
  'parentEventuality',
  'doctor',
  'treatmentItems',
  'serviceRequests',
  'serviceRequests.assignedDoctor',
  'childEventualities',
  'interconsultations',
  'interconsultations.assignedDoctor',
  'interconsultations.requestingDoctor',
];

export function applyConsultationReportFields(
  report: EventualityMedicalReport,
  eventualityType: EventualityType,
  dto: SaveApsConsultationDto,
  doctor: Doctor | null,
): void {
  if (dto.primaryCie10Code !== undefined) report.primaryCie10Code = dto.primaryCie10Code;
  if (dto.secondaryCie10Codes !== undefined) report.secondaryCie10Codes = dto.secondaryCie10Codes;
  if (dto.reasonForConsultation !== undefined)
    report.reasonForConsultation = dto.reasonForConsultation;
  if (dto.currentIllness !== undefined) report.currentIllness = dto.currentIllness;
  if (dto.physicalExam !== undefined) report.physicalExam = dto.physicalExam;
  if (dto.medicalReport !== undefined) report.medicalReport = dto.medicalReport;
  if (dto.admissionDiagnosis !== undefined) report.admissionDiagnosis = dto.admissionDiagnosis;
  if (dto.dischargeDiagnosis !== undefined) report.dischargeDiagnosis = dto.dischargeDiagnosis;
  if (dto.generalTreatmentNotes !== undefined)
    report.generalTreatmentNotes = dto.generalTreatmentNotes;

  if (doctor) {
    report.doctorId = doctor.id;
    report.doctorFullName = `${doctor.firstName} ${doctor.lastName}`;
    report.doctorIdentityCard = `${doctor.typeIdentityCard || 'V'}-${doctor.identityCard}`;
    report.doctorMs = doctor.mpps;
    report.doctorComezu = doctor.comezu;
    report.doctorSpecialty = doctor.specialty;
  }

  if (dto.completeConsultation) {
    report.signedAt = new Date();
    report.status = MedicalReportExtractionStatus.EXTRACTED;
    report.reportType =
      eventualityType === EventualityType.CONSULTATION
        ? 'INFORME DE CONSULTA MÉDICA ESPECIALIZADA'
        : 'INFORME DE ATENCIÓN PRIMARIA EN SALUD (APS)';
  }
}

export function filterNewPendingServiceRequests(
  existing: readonly EventualityServiceRequest[],
  incoming: readonly ServiceRequestItemDto[],
): ServiceRequestItemDto[] {
  const nonPendingIds = new Set(
    existing.filter((r) => r.status !== ServiceRequestStatus.PENDING).map((r) => r.id),
  );
  const convertedKeys = new Set(
    existing
      .filter((r) => r.status === ServiceRequestStatus.CONVERTED)
      .map((r) =>
        r.medicalServiceId
          ? `srv:${r.medicalServiceId}`
          : `name:${r.requestType}:${r.serviceName.trim().toLowerCase()}`,
      ),
  );

  return incoming.filter((sr) => {
    if (sr.id && nonPendingIds.has(sr.id)) return false;
    const key = sr.medicalServiceId
      ? `srv:${sr.medicalServiceId}`
      : `name:${sr.requestType}:${sr.serviceName.trim().toLowerCase()}`;
    return !convertedKeys.has(key);
  });
}

export function applyManualMedicalReportFields(
  report: EventualityMedicalReport,
  dto: UpdateMedicalReportDataDto,
): void {
  if (dto.reportType !== undefined) report.reportType = dto.reportType;
  if (dto.company !== undefined) report.company = dto.company;
  if (dto.doctorFullName !== undefined) report.doctorFullName = dto.doctorFullName;
  if (dto.doctorIdentityCard !== undefined) report.doctorIdentityCard = dto.doctorIdentityCard;
  if (dto.doctorMs !== undefined) report.doctorMs = dto.doctorMs;
  if (dto.doctorComezu !== undefined) report.doctorComezu = dto.doctorComezu;
  if (dto.doctorSpecialty !== undefined) report.doctorSpecialty = dto.doctorSpecialty;
  if (dto.admissionDiagnosis !== undefined) report.admissionDiagnosis = dto.admissionDiagnosis;
  if (dto.medicalReport !== undefined) report.medicalReport = dto.medicalReport;
  if (dto.dischargeDiagnosis !== undefined) report.dischargeDiagnosis = dto.dischargeDiagnosis;
  if (dto.reportDate !== undefined) report.reportDate = dto.reportDate;
  if (dto.reportTime !== undefined) report.reportTime = dto.reportTime;
  if (dto.primaryCie10Code !== undefined) report.primaryCie10Code = dto.primaryCie10Code;
  if (dto.secondaryCie10Codes !== undefined)
    report.secondaryCie10Codes = dto.secondaryCie10Codes ?? [];
  if (dto.reasonForConsultation !== undefined)
    report.reasonForConsultation = dto.reasonForConsultation;
  if (dto.currentIllness !== undefined) report.currentIllness = dto.currentIllness;
  if (dto.physicalExam !== undefined) report.physicalExam = dto.physicalExam;
  if (dto.generalTreatmentNotes !== undefined)
    report.generalTreatmentNotes = dto.generalTreatmentNotes;
  if (dto.doctorId !== undefined) report.doctorId = dto.doctorId;
  if (dto.signedAt !== undefined) report.signedAt = dto.signedAt ? new Date(dto.signedAt) : null;
}

export function applyExtractedMedicalReportResult(
  report: EventualityMedicalReport,
  extracted: Record<string, string | null>,
): void {
  const isEdited = report.status === MedicalReportExtractionStatus.EDITED;
  const pick = (current: string | null | undefined, next: string | null) =>
    isEdited ? (current ?? next) : next;

  report.reportType = pick(report.reportType, extracted.reportType);
  report.company = pick(report.company, extracted.company);
  report.doctorFullName = pick(report.doctorFullName, extracted.doctorFullName);
  report.doctorIdentityCard = pick(report.doctorIdentityCard, extracted.doctorIdentityCard);
  report.doctorMs = pick(report.doctorMs, extracted.doctorMs);
  report.doctorComezu = pick(report.doctorComezu, extracted.doctorComezu);
  report.doctorSpecialty = pick(report.doctorSpecialty, extracted.doctorSpecialty);
  report.admissionDiagnosis = pick(report.admissionDiagnosis, extracted.admissionDiagnosis);
  report.medicalReport = pick(report.medicalReport, extracted.medicalReport);
  report.dischargeDiagnosis = pick(report.dischargeDiagnosis, extracted.dischargeDiagnosis);
  report.reportDate = pick(report.reportDate, extracted.reportDate);
  report.reportTime = pick(report.reportTime, extracted.reportTime);
  if (!isEdited) report.status = MedicalReportExtractionStatus.EXTRACTED;
  report.errorMessage = null;
}

export function mapTreatmentItemPayloads(
  eventualityId: string,
  items: SaveApsConsultationDto['treatmentItems'],
  meta?: { readonly doctorId?: string | null; readonly interconsultationId?: string | null },
) {
  return (items ?? []).map((it, idx) => {
    const applicationMode = it.applicationMode ?? TreatmentApplicationMode.AMBULATORY_RECIPE;
    const isNursing = applicationMode === TreatmentApplicationMode.NURSING_ORDER;
    return {
      eventualityId,
      doctorId: meta?.doctorId ?? null,
      interconsultationId: meta?.interconsultationId ?? null,
      medicationName: it.medicationName,
      presentation: it.presentation || null,
      dosage: isNursing ? null : it.dosage?.trim() || null,
      frequency: isNursing ? null : it.frequency?.trim() || null,
      duration: isNursing ? null : it.duration?.trim() || null,
      administrationRoute: it.administrationRoute || null,
      instructions: it.instructions || null,
      inventoryVariantId: it.inventoryVariantId || null,
      applicationMode,
      quantityRequested: it.quantityRequested ?? null,
      sortOrder: it.sortOrder !== undefined ? it.sortOrder : idx,
    };
  });
}

/**
 * Filtra y formatea únicamente los medicamentos de Récipe Ambulatorio (excluye Enfermería SIRCA).
 */
export function formatPrescriptionTreatmentItems(items: readonly EventualityTreatmentItem[]) {
  return items
    .filter((item) => item.applicationMode !== TreatmentApplicationMode.NURSING_ORDER)
    .map((item) => ({
      medicationName: item.medicationName,
      presentation: item.presentation,
      dosage: item.dosage ?? '',
      frequency: item.frequency ?? '',
      duration: item.duration ?? '',
      administrationRoute: item.administrationRoute,
      instructions: item.instructions,
      applicationMode: item.applicationMode ?? TreatmentApplicationMode.AMBULATORY_RECIPE,
      isNursingOrder: false,
      quantityRequested: null,
    }));
}
