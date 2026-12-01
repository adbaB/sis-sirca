import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson, PersonRole } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { ConsultationFairnessStatusResponse } from '../../eventualities/dto/consultation-fairness.dto';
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
) {
  const roleLabel = cp.role === PersonRole.TITULAR ? 'Titular' : 'Afiliado';
  const planName = cp.plan?.name ?? cp.person?.plan?.name ?? 'Plan SIRCA';
  const capacity = fairness.canBookNow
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
  return doctors.filter((doc) => {
    if (!doc.defaultMedicalServiceId || !doc.defaultMedicalService) return true;
    const result = evaluateServiceEligibility({
      medicalService: doc.defaultMedicalService,
      planName,
      planService: psByServiceId.get(doc.defaultMedicalServiceId) ?? null,
      exclusions,
      affiliationDate: cp.affiliationDate,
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

/** Construye opciones únicas de especialidad médica para Dropdown del Flow. */
export function buildSpecialtyFlowOptions(doctors: readonly Pick<Doctor, 'specialty'>[]) {
  const unique = Array.from(
    new Set(doctors.map((d) => d.specialty?.trim()).filter((s): s is string => Boolean(s))),
  ).sort();
  return [
    { id: 'ALL', title: 'Todas las especialidades' },
    ...unique.map((s) => ({ id: s, title: s.slice(0, 30) })),
  ];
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

/** Valida campos obligatorios de entrada en acciones DATA_EXCHANGE del Flow de consultas. */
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
      return {
        screen: 'SCREEN_CONSULTATION_IDENTIFICATION',
        data: { error: true, error_message: 'Tipo y número de documento son requeridos.' },
      };
    }
  }

  if (
    dataAction === 'fetch_consultation_doctors' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_BENEFICIARY')
  ) {
    if (!data.contract_person_id || typeof data.contract_person_id !== 'string') {
      return {
        screen: 'SCREEN_CONSULTATION_BENEFICIARY',
        data: { error: true, error_message: 'Debe seleccionar un afiliado válido.' },
      };
    }
  }

  if (
    dataAction === 'fetch_consultation_slots' ||
    (!dataAction && body.screen === 'SCREEN_CONSULTATION_DOCTOR_DATE')
  ) {
    if (
      !data.contract_person_id ||
      !data.doctor_id ||
      !data.consultation_date ||
      typeof data.contract_person_id !== 'string' ||
      typeof data.doctor_id !== 'string' ||
      typeof data.consultation_date !== 'string'
    ) {
      return {
        screen: 'SCREEN_CONSULTATION_DOCTOR_DATE',
        data: { error: true, error_message: 'Debe seleccionar médico y fecha válidos.' },
      };
    }
  }

  return null;
}
