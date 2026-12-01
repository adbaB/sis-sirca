import { getCaracasTodayJSDate } from '../../common/utils/date.util';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { Plan } from '../../plans/entities/plan.entity';
import { MONTH_NAMES_ES } from '../../reports/report-utils';
import { DEFAULT_CUTOFF_DAY } from '../constants/contract.constants';
import { SPANISH_DAYS } from '../constants/spanish-dates.constants';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { Contract } from '../entities/contract.entity';
import { ContractType } from '../enums/contract-type.enum';
import {
  BeneficiaryPdfRow,
  ContractPdfTemplateData,
  TitularPdfData,
} from '../interfaces/contract-pdf-data.interface';
import {
  calculateContractExpirationDate,
  formatContractDate,
  formatContractPersonAge,
  getCalendarDateComponents,
} from './contract-date-formatter.helper';
import {
  buildAllMembers,
  buildBeneficiariesSummary,
  buildContractedPlansList,
  buildEmptyRows,
  buildHealthQuestions,
  buildTitularRow,
  formatUsd,
} from './contract-pdf-sections.helper';
import { isSamePerson } from './contract-validator.helper';

export {
  buildAllMembers,
  buildBeneficiariesSummary,
  buildContractedPlansList,
  buildEmptyRows,
  buildHealthQuestions,
  buildTitularRow,
};

export function resolveContractTemplateName(
  contract: Pick<Contract, 'contractType'>,
  titularCp?: ContractPerson,
): 'contract-corporate' | 'contract-affiliation' {
  const isCorporate =
    contract.contractType === ContractType.CORPORATE ||
    titularCp?.person?.typeIdentityCard === TypeIdentityCard.J ||
    titularCp?.person?.typeIdentityCard === TypeIdentityCard.G;
  return isCorporate ? 'contract-corporate' : 'contract-affiliation';
}

export function buildTitularData(
  titularCp?: ContractPerson,
  referenceDate?: Date | string | null,
): TitularPdfData {
  const p = titularCp?.person;
  if (!p) {
    return {
      name: '',
      typeIdentityCard: '',
      identityCard: '',
      birthDateFormatted: '',
      age: '',
      weight: '',
      height: '',
      address: '',
      city: '',
      state: '',
      postalCode: '',
      phone: '',
      alternatePhone: '',
      email: '',
      occupation: '',
      legalRepresentative: '',
    };
  }
  return {
    name: p.name,
    typeIdentityCard: p.typeIdentityCard,
    identityCard: p.identityCard,
    birthDateFormatted: formatContractDate(p.birthDate),
    age: formatContractPersonAge(p.birthDate, { withUnitForYears: true, referenceDate }),
    weight: p.weight || '',
    height: p.height || '',
    address: p.address || '',
    city: p.city || '',
    state: p.state || '',
    postalCode: p.postalCode || '',
    phone: p.phone || '',
    alternatePhone: p.alternatePhone || '',
    email: p.email || '',
    occupation: p.occupation || '',
    legalRepresentative: p.legalRepresentative || '',
  };
}

export function buildBeneficiariesList(
  affiliateCps: ContractPerson[],
  titularCp: ContractPerson | undefined,
  contractPlan?: Plan | null,
  referenceDate?: Date | string | null,
): BeneficiaryPdfRow[] {
  const nonTitulars = affiliateCps.filter((cp) => !isSamePerson(cp, titularCp));
  const list =
    nonTitulars.length > 0
      ? nonTitulars
      : affiliateCps.length > 0
        ? affiliateCps
        : titularCp && (titularCp.plan || titularCp.person?.plan)
          ? [titularCp]
          : [];

  return list
    .filter((cp) => Boolean(cp.person))
    .map((cp, idx) => {
      const person = cp.person;
      const isTitular = isSamePerson(cp, titularCp);
      const plan = cp.plan || person?.plan || contractPlan;
      return {
        index: String(idx + 1).padStart(2, '0'),
        name: person.name,
        typeIdentityCard: person.typeIdentityCard,
        identityCard: person.identityCard,
        relationship: cp.relationship || (isTitular ? 'TITULAR' : '-'),
        birthDateFormatted: formatContractDate(person.birthDate),
        age: formatContractPersonAge(person.birthDate, { withUnitForYears: true, referenceDate }),
        genderLabel: person.gender === true ? 'M' : person.gender === false ? 'F' : '-',
        weight: person.weight || '-',
        height: person.height || '-',
        planName: plan?.name || '-',
        coverage: formatUsd(plan?.coverage),
        monthlyCost: plan?.amount ? Number(plan.amount).toFixed(2) : '0.00',
      };
    });
}

export function buildContractPdfTemplateData(
  fullContract: Contract,
  logoBase64: string,
): ContractPdfTemplateData {
  const titularCp =
    fullContract.contractPersons.find((cp) => cp.role === PersonRole.TITULAR) ??
    fullContract.contractPersons.find((cp) => cp.isBillingOwner === true);
  const affiliateCps = fullContract.contractPersons.filter((cp) => cp.role === PersonRole.AFILIADO);
  const referenceDate =
    fullContract.affiliationDate || fullContract.startDate || getCaracasTodayJSDate();
  const primaryPlanCp = fullContract.contractPersons.find((cp) => cp.plan || cp.person?.plan);
  const contractPlan = primaryPlanCp?.plan || primaryPlanCp?.person?.plan || null;

  const beneficiaries = buildBeneficiariesList(
    affiliateCps,
    titularCp,
    contractPlan,
    referenceDate,
  );
  const contractedPlansList = buildContractedPlansList(fullContract.contractPersons);
  const totalMonthly = contractedPlansList.reduce((acc, item) => acc + Number(item.totalCost), 0);
  const retentionNum = Number(fullContract.retentionPercentage || 0);

  const {
    day: dayNumber,
    monthIndex,
    year: yearNumber,
  } = getCalendarDateComponents(fullContract.affiliationDate || getCaracasTodayJSDate());
  const effectiveStart = fullContract.startDate || fullContract.affiliationDate;
  const effectiveExp =
    fullContract.expirationDate ??
    (effectiveStart ? calculateContractExpirationDate(effectiveStart) : null);

  return {
    contractCode: fullContract.code,
    contractType:
      resolveContractTemplateName(fullContract, titularCp) === 'contract-corporate'
        ? ContractType.CORPORATE
        : ContractType.INDIVIDUAL,
    cutoffDay: fullContract.cutoffDay ?? DEFAULT_CUTOFF_DAY,
    retentionPercentageFormatted: retentionNum.toFixed(2),
    hasRetention: retentionNum > 0,
    totalBeneficiariesCount: beneficiaries.length,
    totalMonthlyAmountFormatted: totalMonthly.toFixed(2),
    affiliationDateFormatted: formatContractDate(fullContract.affiliationDate),
    startDateFormatted: formatContractDate(effectiveStart),
    expirationDateFormatted: formatContractDate(effectiveExp),
    logoBase64,
    titular: buildTitularData(titularCp, referenceDate),
    planName: contractPlan?.name || '',
    beneficiaries,
    emptyRows: buildEmptyRows(beneficiaries.length),
    healthQuestions: buildHealthQuestions(fullContract.contractPersons),
    advisorCode: fullContract.advisor?.code || '',
    advisorName: fullContract.advisor?.name || '',
    dayText: SPANISH_DAYS[dayNumber] || String(dayNumber),
    dayNumber,
    monthText: MONTH_NAMES_ES[monthIndex].toUpperCase(),
    yearNumber,
    titularRow: buildTitularRow(titularCp, referenceDate),
    beneficiariesRow: buildBeneficiariesSummary(
      affiliateCps,
      titularCp,
      contractPlan,
      referenceDate,
    ),
    contractedPlansList,
    allMembers: buildAllMembers(fullContract.contractPersons),
  };
}
