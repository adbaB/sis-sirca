import { BadRequestException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { parseBirthDate } from '../../common/utils/date.util';
import { Person } from '../../persons/entities/person.entity';
import { Plan } from '../../plans/entities/plan.entity';
import { PlansService } from '../../plans/services/plans.service';
import { AffiliatePersonDto } from '../dto/affiliate-person.dto';
import { AffiliationHistory } from '../entities/affiliation-history.entity';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { HealthDeclaration } from '../entities/health-declaration.entity';
import { AffiliationAction } from '../enums/affiliation-action.enum';
import { ContractType } from '../enums/contract-type.enum';
import { HealthExclusionsService } from '../services/health-exclusions.service';
import { migrateFromInactiveContracts } from './contract-migration.helper';

export interface PersistContractAffiliatesParams {
  readonly manager: EntityManager;
  readonly savedContract: Contract;
  readonly affiliates: readonly AffiliatePersonDto[];
  readonly resolvedContractType: ContractType;
  readonly cleanAffiliationDate: string;
  readonly hasBillingOwner: boolean;
  readonly plansService: PlansService;
  readonly healthExclusionsService: HealthExclusionsService;
}

const CONTACT_KEYS = [
  'phone',
  'alternatePhone',
  'email',
  'address',
  'city',
  'state',
  'postalCode',
  'legalRepresentative',
] as const;

function applyPersonFields(person: Person, dto: AffiliatePersonDto, isCorpTitular: boolean): void {
  person.name = dto.name;
  if (!isCorpTitular) {
    if (dto.birthDate) person.birthDate = parseBirthDate(dto.birthDate);
    if (dto.gender !== undefined) person.gender = dto.gender;
    if (dto.weight !== undefined) person.weight = dto.weight;
    if (dto.height !== undefined) person.height = dto.height;
    if (dto.occupation !== undefined) person.occupation = dto.occupation;
  }
  for (const key of CONTACT_KEYS) {
    if (dto[key] !== undefined) person[key] = dto[key];
  }
}

async function upsertAffiliatePerson(
  manager: EntityManager,
  dto: AffiliatePersonDto,
  plan: Plan | null,
  savedContractCode: string,
  isCorpTitular: boolean,
): Promise<{ person: Person; affiliationReason: string | null }> {
  const personRepo = manager.getRepository(Person);
  const cpRepo = manager.getRepository(ContractPerson);
  let person = await personRepo.findOne({
    where: { identityCard: dto.identityCard, typeIdentityCard: dto.typeIdentityCard },
    lock: { mode: 'pessimistic_write' },
  });
  if (person) {
    person = await personRepo.findOne({
      where: { id: person.id },
      relations: ['plan', 'contractPersons', 'contractPersons.contract'],
    });
  }
  if (!person) {
    const created = personRepo.create({
      typeIdentityCard: dto.typeIdentityCard,
      identityCard: dto.identityCard,
      name: dto.name,
      birthDate: isCorpTitular ? undefined : parseBirthDate(dto.birthDate),
      gender: isCorpTitular ? undefined : dto.gender,
      plan: isCorpTitular ? undefined : (plan ?? undefined),
      weight: isCorpTitular ? undefined : dto.weight,
      height: isCorpTitular ? undefined : dto.height,
      occupation: isCorpTitular ? undefined : dto.occupation,
    });
    applyPersonFields(created, dto, isCorpTitular);
    return { person: await personRepo.save(created), affiliationReason: null };
  }

  if (dto.role === PersonRole.AFILIADO) {
    const active = await cpRepo.find({
      where: {
        person: { id: person.id },
        role: PersonRole.AFILIADO,
        contract: { status: In([ContractStatus.ACTIVE, ContractStatus.SUSPENDED]) },
      },
      relations: ['contract'],
    });
    if (active.length > 0) {
      const codes = active.map((cp) => cp.contract.code).join(', ');
      throw new BadRequestException(
        `El afiliado ${person.name} (${person.typeIdentityCard}-${person.identityCard}) ya es beneficiario activo en el contrato: ${codes}. Debe ser desafiliado primero antes de asignarlo a otro contrato.`,
      );
    }
  }

  const { affiliationReason } = await migrateFromInactiveContracts(
    manager,
    person,
    savedContractCode,
  );
  applyPersonFields(person, dto, isCorpTitular);
  if (dto.role === PersonRole.AFILIADO) person.plan = plan as Plan;
  return { person: await personRepo.save(person), affiliationReason };
}

/**
 * Persiste los afiliados de un contrato (Person, ContractPerson, HealthDeclaration,
 * exclusiones médicas e historial de afiliación) sin usar spread de DTOs.
 */
export async function persistContractAffiliates(p: PersistContractAffiliatesParams): Promise<void> {
  const cpRepo = p.manager.getRepository(ContractPerson);
  const historyRepo = p.manager.getRepository(AffiliationHistory);
  const hdRepo = p.manager.getRepository(HealthDeclaration);

  for (const affiliate of p.affiliates) {
    const isCorpTitular =
      p.resolvedContractType === ContractType.CORPORATE && affiliate.role === PersonRole.TITULAR;
    const plan =
      affiliate.role === PersonRole.AFILIADO && affiliate.planId
        ? await p.plansService.findOne(affiliate.planId)
        : null;
    const { person, affiliationReason } = await upsertAffiliatePerson(
      p.manager,
      affiliate,
      plan,
      p.savedContract.code,
      isCorpTitular,
    );
    const resolvedIsBillingOwner = isCorpTitular
      ? true
      : p.hasBillingOwner
        ? (affiliate.isBillingOwner ?? false)
        : affiliate.role === PersonRole.TITULAR;

    const savedCp = await cpRepo.save(
      cpRepo.create({
        contract: p.savedContract,
        person,
        plan: affiliate.role === PersonRole.AFILIADO ? plan : null,
        role: affiliate.role,
        isBillingOwner: resolvedIsBillingOwner,
        relationship: affiliate.relationship,
        affiliationDate:
          affiliate.affiliationDate || p.savedContract.affiliationDate || p.cleanAffiliationDate,
      }),
    );

    if (!isCorpTitular) {
      const declarations = affiliate.healthDeclarations ?? [];
      if (declarations.length > 0) {
        await hdRepo.save(
          declarations.map((hd) =>
            hdRepo.create({
              category: hd.category,
              hasCondition: hd.hasCondition,
              affectedPersons: hd.affectedPersons,
              details: hd.details,
              contractPerson: savedCp,
            }),
          ),
        );
      }
      await p.healthExclusionsService.detectAndPersistExclusions(
        savedCp,
        declarations,
        affiliate.exclusions,
        p.manager,
      );
    }

    if (affiliate.role === PersonRole.AFILIADO) {
      await historyRepo.save(
        historyRepo.create({
          contract: p.savedContract,
          person,
          plan,
          action: AffiliationAction.AFILIACION,
          amount: Number(plan?.amount ?? 0),
          reason: affiliationReason,
          actionDate: p.savedContract.affiliationDate ?? new Date(),
        }),
      );
    }
  }
}
