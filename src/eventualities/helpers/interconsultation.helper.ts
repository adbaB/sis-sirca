import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { SaveInterconsultationDto } from '../dto/save-interconsultation.dto';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';

const GLOBAL_INTERCONSULT_PERMS = ['update:eventualities', 'manage:eventualities'] as const;

export function assertDoctorCanAttendInterconsultation(params: {
  readonly interconsultation: Pick<EventualityInterconsultation, 'assignedDoctorId' | 'status'>;
  readonly userDoctorId?: string | null;
  readonly userPermissions: readonly string[];
  readonly isMedicalAuditor?: boolean;
}): void {
  const { interconsultation, userDoctorId, userPermissions, isMedicalAuditor } = params;
  const hasGlobal = GLOBAL_INTERCONSULT_PERMS.some((p) => userPermissions.includes(p));
  const hasClinical =
    hasGlobal ||
    userPermissions.includes('attend:aps') ||
    userPermissions.includes('attend:consultations');

  const auditorOnly =
    Boolean(isMedicalAuditor) || (userPermissions.includes('audit:medical') && !hasClinical);

  if (auditorOnly || Boolean(isMedicalAuditor)) {
    throw new UnauthorizedDomainException(
      'El perfil de Médico Auditor es de solo lectura y no permite atender interconsultas.',
    );
  }
  if (!hasClinical) {
    throw new UnauthorizedDomainException(
      'No posee permisos clínicos para atender interconsultas.',
    );
  }
  if (interconsultation.status === InterconsultationStatus.CANCELLED) {
    throw new InvalidDomainOperationException(
      'Esta interconsulta fue cancelada y no puede ser modificada.',
    );
  }
  if (!hasGlobal && (!userDoctorId || interconsultation.assignedDoctorId !== userDoctorId)) {
    throw new UnauthorizedDomainException(
      'Solo el médico asignado puede atender y redactar el informe de esta interconsulta.',
    );
  }
}

export function applyInterconsultationReportFields(
  ic: EventualityInterconsultation,
  dto: SaveInterconsultationDto,
  doctor: Doctor | null,
): void {
  if (dto.primaryCie10Code !== undefined) ic.primaryCie10Code = dto.primaryCie10Code;
  if (dto.secondaryCie10Codes !== undefined) ic.secondaryCie10Codes = dto.secondaryCie10Codes;
  if (dto.reasonForConsultation !== undefined) ic.reasonForConsultation = dto.reasonForConsultation;
  if (dto.currentIllness !== undefined) ic.currentIllness = dto.currentIllness;
  if (dto.physicalExam !== undefined) ic.physicalExam = dto.physicalExam;
  if (dto.medicalReport !== undefined) ic.medicalReport = dto.medicalReport;
  if (dto.admissionDiagnosis !== undefined) ic.admissionDiagnosis = dto.admissionDiagnosis;
  if (dto.dischargeDiagnosis !== undefined) ic.dischargeDiagnosis = dto.dischargeDiagnosis;
  if (dto.generalTreatmentNotes !== undefined) ic.generalTreatmentNotes = dto.generalTreatmentNotes;

  if (doctor) {
    ic.doctorFullName = `${doctor.firstName} ${doctor.lastName}`;
    ic.doctorIdentityCard = `${doctor.typeIdentityCard || 'V'}-${doctor.identityCard}`;
    ic.doctorMs = doctor.mpps;
    ic.doctorComezu = doctor.comezu;
    ic.doctorSpecialty = doctor.specialty;
  }

  if (dto.completeInterconsultation) {
    ic.status = InterconsultationStatus.COMPLETED;
    ic.isDischargeReport = true;
    ic.signedAt = new Date();
  } else if (ic.status === InterconsultationStatus.PENDING) {
    ic.status = InterconsultationStatus.IN_PROGRESS;
    ic.startedAt = ic.startedAt ?? new Date();
  }
}

export function hasOpenInterconsultations(
  rows: readonly Pick<EventualityInterconsultation, 'status'>[],
): boolean {
  return rows.some(
    (r) =>
      r.status === InterconsultationStatus.PENDING ||
      r.status === InterconsultationStatus.IN_PROGRESS,
  );
}
