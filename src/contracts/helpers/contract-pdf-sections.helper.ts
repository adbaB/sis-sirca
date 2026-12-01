import { Person, TypeIdentityCard } from '../../persons/entities/person.entity';
import { Plan } from '../../plans/entities/plan.entity';
import { HEALTH_CATEGORIES_METADATA } from '../constants/health-categories.constants';
import { ContractPerson } from '../entities/contract-person.entity';
import { HealthDeclaration } from '../entities/health-declaration.entity';
import {
  BeneficiarySummaryRow,
  ContractedPlanSummary,
  ContractMember,
  HealthQuestionPdfItem,
  TitularSummaryRow,
} from '../interfaces/contract-pdf-data.interface';
import { formatContractPersonAge, getContractPersonAge } from './contract-date-formatter.helper';
import { isSamePerson } from './contract-validator.helper';

export const formatUsd = (val?: number | string | null): string =>
  val
    ? Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';

export function buildEmptyRows(currentCount: number): string[] {
  const emptyRows: string[] = [];
  for (let i = currentCount + 1; i <= 7; i++) emptyRows.push(String(i).padStart(2, '0'));
  return emptyRows;
}

export function buildHealthQuestions(contractPersons: ContractPerson[]): HealthQuestionPdfItem[] {
  const allDeclarations: HealthDeclaration[] = contractPersons.flatMap(
    (cp) => cp.healthDeclarations ?? [],
  );
  return HEALTH_CATEGORIES_METADATA.map((meta) => {
    const matching = allDeclarations.filter((d) => d.category === meta.category && d.hasCondition);
    const affectedDetails = matching
      .map((d) => {
        const cp = contractPersons.find((c) => c.id === d.contractPerson?.id);
        return `${cp?.person?.name || 'Desconocido'}${d.details ? `: ${d.details}` : ''}`;
      })
      .join(', ');
    return {
      id: meta.id,
      title: meta.title,
      description: meta.description,
      hasCondition: matching.length > 0,
      affectedDetails,
    };
  });
}

export function buildTitularRow(
  titularCp: ContractPerson | undefined,
  referenceDate?: Date | string | null,
): TitularSummaryRow | null {
  const titularPlan = titularCp?.plan || titularCp?.person?.plan;
  if (!titularCp?.person || !titularPlan) return null;
  return {
    name: titularCp.person.name,
    typeIdentityCard: titularCp.person.typeIdentityCard,
    identityCard: titularCp.person.identityCard,
    age: formatContractPersonAge(titularCp.person.birthDate, {
      withUnitForYears: true,
      referenceDate,
    }),
    planName: titularPlan.name,
    coverage: formatUsd(titularPlan.coverage),
    monthlyCost: titularPlan.amount ? Number(titularPlan.amount).toFixed(2) : '0.00',
  };
}

export function buildBeneficiariesSummary(
  affiliateCps: ContractPerson[],
  titularCp: ContractPerson | undefined,
  contractPlan?: Plan | null,
  referenceDate?: Date | string | null,
): BeneficiarySummaryRow[] {
  return affiliateCps
    .filter((cp) => Boolean(cp.person) && !isSamePerson(cp, titularCp))
    .map((cp) => {
      const plan = cp.plan || cp.person?.plan || contractPlan;
      return {
        name: cp.person.name,
        typeIdentityCard: cp.person.typeIdentityCard,
        identityCard: cp.person.identityCard,
        age: formatContractPersonAge(cp.person.birthDate, {
          withUnitForYears: true,
          referenceDate,
        }),
        planName: plan?.name || '-',
        coverage: formatUsd(plan?.coverage),
        monthlyCost: plan ? Number(plan.amount).toFixed(2) : '0.00',
      };
    });
}

export function buildContractedPlansList(
  contractPersons: ContractPerson[],
): ContractedPlanSummary[] {
  const map = new Map<
    string,
    { count: number; coverage: string; unitCost: number; totalCost: number }
  >();
  for (const cp of contractPersons) {
    const plan = cp.plan || cp.person?.plan;
    if (!plan) continue;
    const planName = plan.name.toUpperCase();
    const unitCost = Number(plan.amount) || 0;
    const existing = map.get(planName);
    if (existing) {
      existing.count += 1;
      existing.totalCost += unitCost;
    } else {
      map.set(planName, {
        count: 1,
        coverage: formatUsd(plan.coverage),
        unitCost,
        totalCost: unitCost,
      });
    }
  }
  return Array.from(map.entries()).map(([name, data]) => ({
    name,
    count: data.count,
    coverage: data.coverage,
    unitCost: data.unitCost.toFixed(2),
    totalCost: data.totalCost.toFixed(2),
  }));
}

export function buildAllMembers(contractPersons: ContractPerson[]): ContractMember[] {
  const uniqueMap = new Map<string, Person>();
  for (const cp of contractPersons) {
    if (cp.person) {
      const key = `${cp.person.typeIdentityCard}-${cp.person.identityCard}`;
      if (!uniqueMap.has(key)) uniqueMap.set(key, cp.person);
    }
  }
  return Array.from(uniqueMap.values()).map((person) => {
    const ageNum = person.birthDate ? getContractPersonAge(person.birthDate) : 99;
    return {
      name: person.name,
      isPN:
        person.typeIdentityCard === TypeIdentityCard.PN ||
        (Boolean(person.birthDate) && ageNum < 18),
    };
  });
}
