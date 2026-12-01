import { BadRequestException } from '@nestjs/common';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { AffiliatePersonDto } from '../dto/affiliate-person.dto';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { ContractType } from '../enums/contract-type.enum';

/**
 * Validates corporate-specific rules when the contract is CORPORATE or titular is J/G.
 */
function validateCorporateAffiliates(
  affiliates: AffiliatePersonDto[],
  primaryTitular: AffiliatePersonDto | undefined,
): void {
  if (
    !primaryTitular ||
    (primaryTitular.typeIdentityCard !== TypeIdentityCard.J &&
      primaryTitular.typeIdentityCard !== TypeIdentityCard.G)
  ) {
    throw new BadRequestException(
      'Un contrato corporativo debe tener un titular jurídico con RIF (J o G).',
    );
  }

  if (!primaryTitular.legalRepresentative || primaryTitular.legalRepresentative.trim() === '') {
    throw new BadRequestException(
      'El representante legal es obligatorio para contratos corporativos.',
    );
  }

  if (primaryTitular.planId) {
    throw new BadRequestException(
      'El titular jurídico de un contrato corporativo no puede tener un plan asignado.',
    );
  }

  const hasBeneficiary = affiliates.some((a) => a.role === PersonRole.AFILIADO);
  if (!hasBeneficiary) {
    throw new BadRequestException(
      'Un contrato corporativo debe incluir al menos un beneficiario (AFILIADO).',
    );
  }
}

/**
 * Validates the structure and domain rules of affiliates before contract creation.
 */
export function validateContractAffiliates(
  affiliates: AffiliatePersonDto[],
  contractType: ContractType = ContractType.INDIVIDUAL,
): void {
  const titulars = affiliates.filter((a) => a.role === PersonRole.TITULAR);
  if (titulars.length > 1) {
    throw new BadRequestException('Solo puede haber un TITULAR por contrato.');
  }

  const billingOwners = affiliates.filter((a) => a.isBillingOwner === true);
  if (billingOwners.length > 1) {
    throw new BadRequestException('Solo puede haber un responsable de facturación por contrato.');
  }

  const primaryTitular = titulars[0] ?? billingOwners[0];
  const isCorporate =
    contractType === ContractType.CORPORATE ||
    primaryTitular?.typeIdentityCard === TypeIdentityCard.J ||
    primaryTitular?.typeIdentityCard === TypeIdentityCard.G;

  if (isCorporate) {
    validateCorporateAffiliates(affiliates, primaryTitular);
  }

  const seenDocuments = new Set<string>();
  for (const affiliate of affiliates) {
    const docKey = `${affiliate.typeIdentityCard}-${affiliate.identityCard}`;
    if (seenDocuments.has(docKey)) {
      throw new BadRequestException(
        `La persona con cédula ${docKey} está duplicada en la lista de afiliados.`,
      );
    }
    seenDocuments.add(docKey);
  }

  for (const affiliate of affiliates) {
    if (affiliate.role === PersonRole.AFILIADO && !affiliate.planId) {
      throw new BadRequestException(
        `El afiliado ${affiliate.name} (${affiliate.typeIdentityCard}-${affiliate.identityCard}) debe tener un plan asignado.`,
      );
    }

    if (affiliate.planId) {
      if (!affiliate.birthDate || affiliate.birthDate.trim() === '') {
        throw new BadRequestException(
          `La fecha de nacimiento es obligatoria para ${affiliate.name} (${affiliate.typeIdentityCard}-${affiliate.identityCard}) porque tiene un plan asociado.`,
        );
      }
      if (
        affiliate.weight === undefined ||
        affiliate.weight === null ||
        Number(affiliate.weight) <= 0
      ) {
        throw new BadRequestException(
          `El peso es obligatorio y debe ser mayor a 0 para ${affiliate.name} (${affiliate.typeIdentityCard}-${affiliate.identityCard}) porque tiene un plan asociado.`,
        );
      }
      if (
        affiliate.height === undefined ||
        affiliate.height === null ||
        Number(affiliate.height) <= 0
      ) {
        throw new BadRequestException(
          `La talla es obligatoria y debe ser mayor a 0 para ${affiliate.name} (${affiliate.typeIdentityCard}-${affiliate.identityCard}) porque tiene un plan asociado.`,
        );
      }
    }
  }
}

/**
 * Checks if two ContractPerson instances refer to the same physical person based on identity document.
 */
export function isSamePerson(cp1?: ContractPerson | null, cp2?: ContractPerson | null): boolean {
  if (!cp1?.person || !cp2?.person) return false;
  return (
    cp1.person.typeIdentityCard === cp2.person.typeIdentityCard &&
    cp1.person.identityCard === cp2.person.identityCard
  );
}
