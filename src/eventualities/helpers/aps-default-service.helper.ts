import { EntityManager } from 'typeorm';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { evaluateServiceEligibility } from './service-eligibility.helper';

/**
 * Al cerrar una consulta APS (`completeConsultation: true`), asigna de forma no bloqueante
 * el servicio por defecto del médico únicamente si `eventuality.medicalServiceId` está vacío
 * y el servicio está `COVERED` en el plan activo del afiliado.
 */
export async function tryAssignApsDefaultServiceOnClose(
  em: EntityManager,
  eventuality: Eventuality,
  doctor: Doctor | null,
): Promise<void> {
  if (
    eventuality.type !== EventualityType.APS ||
    eventuality.medicalServiceId ||
    !doctor?.defaultMedicalServiceId
  ) {
    return;
  }

  const cp = await em.getRepository(ContractPerson).findOne({
    where: { id: eventuality.contractPersonId },
    relations: { contract: true, plan: true, person: { plan: true } },
  });
  const effectivePlan = cp?.plan ?? cp?.person?.plan;
  if (!cp || !effectivePlan?.id) {
    return;
  }

  const [medicalService, planService, exclusions] = await Promise.all([
    em.getRepository(MedicalService).findOne({
      where: { id: doctor.defaultMedicalServiceId },
      relations: { category: true },
    }),
    em.getRepository(PlanService).findOne({
      where: { planId: effectivePlan.id, medicalServiceId: doctor.defaultMedicalServiceId },
    }),
    em.getRepository(ContractPersonExclusion).find({
      where: { contractPersonId: cp.id },
    }),
  ]);

  if (!medicalService) {
    return;
  }

  const evaluation = evaluateServiceEligibility({
    medicalService,
    planName: effectivePlan.name || 'Plan asignado',
    planService,
    exclusions: exclusions ?? [],
    affiliationDate: cp.affiliationDate ?? cp.contract?.affiliationDate ?? new Date(),
  });

  if (evaluation.status === 'COVERED') {
    eventuality.medicalServiceId = doctor.defaultMedicalServiceId;
  }
}
