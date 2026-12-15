import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson, PersonRole } from '../../contracts/entities/contract-person.entity';
import { Contract, ContractStatus } from '../../contracts/entities/contract.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import type {
  ConsultationAvailabilityDay,
  ConsultationFairnessStatusResponse,
} from '../../eventualities/dto/consultation-fairness.dto';
import { PriorityTier } from '../../eventualities/enums/consultation-fairness.enum';
import { evaluateServiceEligibility } from '../../eventualities/helpers/service-eligibility.helper';
import { PlanService } from '../../plans/entities/plan-service.entity';
import type { FlowDecryptedPayload, FlowResponse } from '../interfaces/flow.interface';

const TIER_LABELS: Record<PriorityTier, string> = {
  [PriorityTier.LOW]: 'Prioridad Baja',
  [PriorityTier.MEDIUM]: 'Prioridad Media',
  [PriorityTier.HIGH]: 'Prioridad Alta',
};

/** Formatea una opción de afiliado para RadioButtonsGroup del Meta Flow. */
export function mapAffiliateFlowOption(
  cp: ContractPerson,
  fairness: ConsultationFairnessStatusResponse,
  hasActiveAppointment = false,
) {
  const roleLabel = cp.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado';
  const planName = cp.plan?.name ?? cp.person?.plan?.name ?? 'Plan SIRCA';
  const capacity = hasActiveAppointment
    ? 'Cita activa (gestionar)'
    : fairness.canBookNow
      ? `${TIER_LABELS[fairness.priorityTier]} (${fairness.horizonDays}d)`
      : `Límite alcanzado${fairness.nextOpeningDate ? ` • Próx: ${fairness.nextOpeningDate}` : ''}`;
  return {
    id: cp.id,
    title: (cp.person?.name || 'Afiliado').slice(0, 30),
    description: `${roleLabel} • ${planName} • ${capacity}`,
  };
}

/** Filtra médicos habilitados cuya consulta predeterminada esté cubierta por el plan del afiliado. */
export function filterDoctorsByPlanCoverage(
  cp: ContractPerson,
  doctors: Doctor[],
  planName: string,
  planServices: PlanService[],
  exclusions: ContractPersonExclusion[],
): Doctor[] {
  const psByServiceId = new Map(planServices.map((ps) => [ps.medicalServiceId, ps]));
  const affiliationDate = cp.affiliationDate ?? cp.contract?.affiliationDate ?? new Date();
  return doctors.filter((doc) => {
    if (!doc.defaultMedicalServiceId || !doc.defaultMedicalService) return true;
    const result = evaluateServiceEligibility({
      medicalService: doc.defaultMedicalService,
      planName,
      planService: psByServiceId.get(doc.defaultMedicalServiceId) ?? null,
      exclusions,
      affiliationDate,
    });
    return result.status === 'COVERED';
  });
}

/** Formatea fecha y hora de cita en zona America/Caracas para resumen de WhatsApp. */
export function formatCaracasAppointmentDateTime(dateInput: Date | string): string {
  const dt =
    dateInput instanceof Date
      ? DateTime.fromJSDate(dateInput).setZone(CARACAS_ZONE)
      : DateTime.fromISO(dateInput, { zone: CARACAS_ZONE }).setZone(CARACAS_ZONE);
  return dt.isValid ? dt.toFormat('dd/MM/yyyy hh:mm a') : String(dateInput);
}

/** Construye opciones únicas de especialidad médica cubiertas por el plan (sin opción genérica ALL). */
export function buildCoveredSpecialtyOptions(doctors: readonly Pick<Doctor, 'specialty'>[]) {
  const unique = Array.from(
    new Set(doctors.map((d) => d.specialty?.trim()).filter((s): s is string => Boolean(s))),
  ).sort((a, b) => a.localeCompare(b, 'es'));
  return unique.map((s) => ({ id: s, title: s.slice(0, 30) }));
}

/** Extrae las fechas YYYY-MM-DD sin cupos elegibles para CalendarPicker.unavailable-dates. */
export function extractUnavailableDates(
  days: readonly Pick<ConsultationAvailabilityDay, 'date' | 'eligibleCount'>[],
): string[] {
  return days.filter((d) => d.eligibleCount <= 0).map((d) => d.date);
}

/** Evalúa si un contrato activo está en ventana de carencia de 7 días tras reactivación por mora. */
export function isContractInReactivationGrace(
  contract: Pick<Contract, 'reactivationEligibleAt'> | null | undefined,
  now: Date = new Date(),
): { readonly inGrace: boolean; readonly eligibleDateLabel: string | null } {
  const eligibleAt = contract?.reactivationEligibleAt;
  if (!eligibleAt) return { inGrace: false, eligibleDateLabel: null };
  const eligibleDt =
    eligibleAt instanceof Date
      ? DateTime.fromJSDate(eligibleAt).setZone(CARACAS_ZONE)
      : DateTime.fromISO(String(eligibleAt), { zone: CARACAS_ZONE }).setZone(CARACAS_ZONE);
  const nowDt = DateTime.fromJSDate(now).setZone(CARACAS_ZONE);
  if (!eligibleDt.isValid || eligibleDt.toMillis() <= nowDt.toMillis()) {
    return { inGrace: false, eligibleDateLabel: null };
  }
  return {
    inGrace: true,
    eligibleDateLabel: eligibleDt.toFormat('dd/MM/yyyy'),
  };
}

/** Filtra afiliados de contratos activos con saldo positivo o contrato interno SIRCA. */
export function filterEligibleConsultationAffiliates(
  activeCps: readonly ContractPerson[],
  periods: readonly Pick<ContractCoveragePeriod, 'contractPersonId' | 'remainingCoverage'>[],
): ContractPerson[] {
  const balanceByCp = new Map(
    periods.map((p) => [p.contractPersonId, Number(p.remainingCoverage)]),
  );
  return activeCps.filter(
    (cp) =>
      cp.contract?.status === ContractStatus.ACTIVE &&
      (Boolean(cp.contract?.isInternalStaff) || (balanceByCp.get(cp.id) ?? 0) > 0),
  );
}

/** Construye una respuesta de error compatible con el esquema v7.3 de SCREEN_CONSULTATION_IDENTIFICATION. */
export function buildIdentificationErrorResponse(
  errorTitle: string,
  errorText: string,
): FlowResponse {
  return {
    screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
    data: {
      has_error: true,
      error_title: errorTitle,
      error_text: errorText,
    },
  };
}

/** Valida campos obligatorios de entrada en acciones DATA_EXCHANGE del Flow de consultas v7.3. */
export function validateConsultationDataExchange(body: FlowDecryptedPayload): FlowResponse | null {
  const data = body.data || {};
  const dataAction = data.action;

  if (
    dataAction === 'fetch_consultation_affiliates' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_IDENTIFICATION')
  ) {
    if (
      !data.doc_number ||
      !data.doc_type ||
      typeof data.doc_number !== 'string' ||
      typeof data.doc_type !== 'string'
    ) {
      return buildIdentificationErrorResponse(
        'Datos requeridos',
        'Tipo y número de documento son obligatorios para continuar.',
      );
    }
  }

  if (
    dataAction === 'fetch_consultation_specialties' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_BENEFICIARY')
  ) {
    if (!data.contract_person_id || typeof data.contract_person_id !== 'string') {
      return buildIdentificationErrorResponse(
        'Afiliado no seleccionado',
        'Debe seleccionar un afiliado válido para continuar.',
      );
    }
  }

  if (
    dataAction === 'fetch_consultation_doctors' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_SPECIALTY')
  ) {
    if (
      !data.contract_person_id ||
      !data.specialty ||
      typeof data.contract_person_id !== 'string' ||
      typeof data.specialty !== 'string'
    ) {
      return buildIdentificationErrorResponse(
        'Especialidad requerida',
        'Debe seleccionar una especialidad médica válida para continuar.',
      );
    }
  }

  if (
    dataAction === 'fetch_consultation_dates' ||
    (!dataAction &&
      (body.screen === 'SCREEN_CONSULTATION_DOCTOR' ||
        body.screen === 'SCREEN_CONSULTATION_MANAGE_EXISTING'))
  ) {
    if (
      !data.contract_person_id ||
      !data.doctor_id ||
      typeof data.contract_person_id !== 'string' ||
      typeof data.doctor_id !== 'string'
    ) {
      return buildIdentificationErrorResponse(
        'Médico requerido',
        'Debe seleccionar un médico válido para consultar fechas disponibles.',
      );
    }
  }

  if (
    dataAction === 'fetch_consultation_slots' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_DATE')
  ) {
    if (
      !data.contract_person_id ||
      !data.doctor_id ||
      !data.consultation_date ||
      typeof data.contract_person_id !== 'string' ||
      typeof data.doctor_id !== 'string' ||
      typeof data.consultation_date !== 'string'
    ) {
      return buildIdentificationErrorResponse(
        'Fecha requerida',
        'Debe seleccionar una fecha habilitada para ver los horarios disponibles.',
      );
    }
  }

  return null;
}
