import { DateTime } from 'luxon';
import { marked } from 'marked';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';

export interface InterconsultationPdfSection {
  readonly id: string;
  readonly reason: string;
  readonly requestingDoctorName: string | null;
  readonly doctorFullName: string;
  readonly doctorSpecialty: string;
  readonly doctorIdCard: string;
  readonly doctorMs: string;
  readonly doctorComezu: string | null;
  readonly doctorSignatureUrl: string | null;
  readonly signedAtFormatted: string;
  readonly primaryCie10Formatted: string;
  readonly secondaryCie10List: Array<{ code: string; description: string }>;
  readonly dischargeDiagnosis: string | null;
  readonly reasonForConsultation: string;
  readonly currentIllnessHtml: string;
  readonly physicalExamHtml: string;
  readonly medicalReportHtml: string;
  readonly isDischargeReport: boolean;
}

function formatCaracasDateTime(dateInput?: Date | string | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  return DateTime.fromJSDate(d)
    .setZone(CARACAS_ZONE)
    .setLocale('es-VE')
    .toLocaleString({ dateStyle: 'medium', timeStyle: 'short' });
}

export async function buildInterconsultationPdfSections(
  interconsultations: readonly EventualityInterconsultation[] | undefined,
  targetInterconsultationId?: string,
): Promise<InterconsultationPdfSection[]> {
  if (!interconsultations || interconsultations.length === 0) return [];

  const filtered = targetInterconsultationId
    ? interconsultations.filter((ic) => ic.id === targetInterconsultationId)
    : interconsultations.filter((ic) => ic.status === InterconsultationStatus.COMPLETED);

  const sorted = [...filtered].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  return Promise.all(
    sorted.map(async (ic) => {
      const assigned = ic.assignedDoctor;
      const reqDoc = ic.requestingDoctor;
      const doctorFullName = assigned
        ? `${assigned.firstName} ${assigned.lastName}`
        : ic.doctorFullName || 'Médico Interconsultante';
      const doctorSpecialty = assigned?.specialty || ic.doctorSpecialty || 'Especialista';
      const doctorIdCard = assigned
        ? `${assigned.typeIdentityCard || 'V'}-${assigned.identityCard}`
        : ic.doctorIdentityCard || 'N/A';
      const doctorMs = assigned?.mpps || ic.doctorMs || 'N/A';
      const doctorComezu = assigned?.comezu || ic.doctorComezu || null;
      const doctorSignatureUrl = assigned?.digitalSignatureUrl || null;

      const primaryCie10Formatted = ic.primaryCie10Code
        ? `${ic.primaryCie10Code}${ic.admissionDiagnosis ? ` - ${ic.admissionDiagnosis}` : ''}`
        : ic.admissionDiagnosis || ic.dischargeDiagnosis || 'No especificado';

      return {
        id: ic.id,
        reason: ic.reason,
        requestingDoctorName: reqDoc ? `Dr(a). ${reqDoc.firstName} ${reqDoc.lastName}` : null,
        doctorFullName,
        doctorSpecialty,
        doctorIdCard,
        doctorMs,
        doctorComezu,
        doctorSignatureUrl,
        signedAtFormatted: formatCaracasDateTime(ic.signedAt ?? ic.updatedAt),
        primaryCie10Formatted,
        secondaryCie10List: ic.secondaryCie10Codes || [],
        dischargeDiagnosis: ic.dischargeDiagnosis || null,
        reasonForConsultation: ic.reasonForConsultation || '',
        currentIllnessHtml: ic.currentIllness ? await marked.parse(ic.currentIllness) : '',
        physicalExamHtml: ic.physicalExam ? await marked.parse(ic.physicalExam) : '',
        medicalReportHtml: ic.medicalReport ? await marked.parse(ic.medicalReport) : '',
        isDischargeReport: ic.isDischargeReport,
      };
    }),
  );
}
