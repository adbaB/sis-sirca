import { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { UpdateExtractionItemDto } from '../dto/update-extraction-details.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityExtractionDetail,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { assertServiceCoveredForAffiliation } from './service-eligibility.helper';

/**
 * Valida estrictamente que todo servicio del catálogo SIRCA nuevo o modificado
 * en la hoja de consumo de una eventualidad `STUDY` pertenezca al plan activo del afiliado.
 */
export async function assertStudyExtractionServicesEligible(
  em: EntityManager,
  eventuality: Eventuality,
  items: readonly UpdateExtractionItemDto[],
  prevById: ReadonlyMap<string, EventualityExtractionDetail>,
): Promise<void> {
  if (eventuality.type !== EventualityType.STUDY) {
    return;
  }

  const candidateServiceIds = new Set<string>();
  for (const item of items) {
    if (item.status === ExtractionStatus.REMOVED || !item.medicalServiceId) {
      continue;
    }
    const prevServiceId = item.id ? prevById.get(item.id)?.medicalServiceId : undefined;
    if (item.medicalServiceId === prevServiceId) {
      continue;
    }
    candidateServiceIds.add(item.medicalServiceId);
  }

  if (candidateServiceIds.size === 0) {
    return;
  }

  const cp = await em.getRepository(ContractPerson).findOne({
    where: { id: eventuality.contractPersonId },
    relations: { contract: true, plan: true, person: { plan: true } },
  });
  if (!cp) {
    throw new InvalidDomainOperationException(
      'El afiliado no posee una afiliación contractual válida para validar estudios del plan.',
    );
  }

  for (const medicalServiceId of candidateServiceIds) {
    await assertServiceCoveredForAffiliation(em, cp, medicalServiceId);
  }
}
