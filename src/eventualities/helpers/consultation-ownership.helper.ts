import { UnauthorizedDomainException } from '../../common/exceptions/domain-exceptions';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';

export interface AssertDoctorClinicalAccessParams {
  readonly userPermissions: readonly string[];
  readonly userDoctorId?: string | null;
  readonly isMedicalAuditor?: boolean;
  readonly eventuality: Pick<Eventuality, 'type' | 'doctorId'>;
  readonly assignedInterconsultationDoctorIds?: readonly string[];
  readonly action?: string;
}

const GLOBAL_CLINICAL_PERMISSIONS = [
  'update:eventualities',
  'manage:eventualities',
  'attend:aps',
] as const;

/**
 * Valida la propiedad clínica y los permisos efectivos del médico sobre una eventualidad.
 * Bloquea cualquier mutación para Médico Auditor y restringe a Médico Consultas a sus
 * propias eventualidades de tipo CONSULTATION.
 */
export function assertDoctorClinicalAccess(params: AssertDoctorClinicalAccessParams): void {
  const {
    userPermissions,
    userDoctorId,
    isMedicalAuditor,
    eventuality,
    assignedInterconsultationDoctorIds,
    action,
  } = params;
  const actionLabel = action || 'realizar esta operación clínica';

  const hasGlobalClinical = GLOBAL_CLINICAL_PERMISSIONS.some((p) => userPermissions.includes(p));
  const hasConsultationPerm = userPermissions.includes('attend:consultations');

  const isReadOnlyAuditor =
    Boolean(isMedicalAuditor) ||
    (userPermissions.includes('audit:medical') && !hasGlobalClinical && !hasConsultationPerm);

  if (isReadOnlyAuditor) {
    throw new UnauthorizedDomainException(
      `El perfil de Médico Auditor es de solo lectura y no permite ${actionLabel}.`,
    );
  }

  if (hasGlobalClinical) {
    return;
  }

  if (hasConsultationPerm) {
    const isAssignedInterconsultant = Boolean(
      userDoctorId && assignedInterconsultationDoctorIds?.includes(userDoctorId),
    );
    if (isAssignedInterconsultant) {
      return;
    }
    if (eventuality.type !== EventualityType.CONSULTATION) {
      throw new UnauthorizedDomainException(
        `Su rol únicamente permite ${actionLabel} sobre eventualidades de tipo CONSULTATION.`,
      );
    }
    if (!userDoctorId || eventuality.doctorId !== userDoctorId) {
      throw new UnauthorizedDomainException(
        `Solo puede ${actionLabel} en consultas médicas asignadas a su perfil médico.`,
      );
    }
    return;
  }

  throw new UnauthorizedDomainException(
    `No posee permisos clínicos suficientes para ${actionLabel}.`,
  );
}
