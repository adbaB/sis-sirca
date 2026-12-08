import { formatToISODateString } from '../../common/utils/date.util';
import { EventualityType } from '../enums/eventuality.enum';
import {
  AffiliateCoveragePeriodSnapshot,
  AffiliateEventualityMetrics,
  ContractAffiliateEventualityItem,
  ContractAffiliateEventualityOverview,
  ContractEventualitiesSummary,
  RecurrenceTemperatureLevel,
} from '../interfaces/contract-eventualities-overview.interface';
import {
  calculateAffiliateTemperature,
  calculateCoverageUtilizationPct,
  CoveragePeriodRecordInput,
  mapCoveragePeriodToSnapshot,
  resolveEffectiveCoverageSnapshot,
} from './affiliate-recurrence-temperature.helper';

export interface RawAffiliateAggregateRow {
  readonly contract_person_id: string;
  readonly total_valid: number | string;
  readonly active_count: number | string;
  readonly closed_count: number | string;
  readonly recent_90d_count: number | string;
  readonly emergency_count: number | string;
  readonly hospitalization_count: number | string;
  readonly aps_count: number | string;
  readonly consultation_count: number | string;
  readonly study_count: number | string;
  readonly total_cost: number | string;
  readonly total_coverage_deducted: number | string;
  readonly total_reserved_amount: number | string;
  readonly last_eventuality_at: Date | string | null;
}

export interface RawPeriodCountRow {
  readonly coverage_period_id: string;
  readonly total_valid: number | string;
}

export interface AffiliateEntityInput {
  readonly id: string;
  readonly role: string;
  readonly relationship?: string | null;
  readonly isBillingOwner: boolean;
  readonly affiliationDate?: Date | string | null;
  readonly plan?: { readonly name?: string | null; readonly coverage?: number | null } | null;
  readonly person: {
    readonly id: string;
    readonly name: string;
    readonly typeIdentityCard: string;
    readonly identityCard: string;
    readonly plan?: { readonly name?: string | null; readonly coverage?: number | null } | null;
  };
}

export interface EventualityItemEntityInput {
  readonly id: string;
  readonly claimNumber?: string | null;
  readonly type: EventualityType;
  readonly status: ContractAffiliateEventualityItem['status'];
  readonly clinicName?: string | null;
  readonly admissionDate?: Date | string | null;
  readonly dischargeDate?: Date | string | null;
  readonly createdAt: Date | string;
  readonly closedAt?: Date | string | null;
  readonly totalCost: number;
  readonly totalCoverageDeducted: number;
  readonly reservedCoverageAmount: number;
  readonly coveragePeriodId: string;
  readonly coveragePeriod?: { readonly periodNumber?: number | null } | null;
  readonly doctor?: {
    readonly firstName?: string | null;
    readonly lastName?: string | null;
  } | null;
  readonly medicalService?: { readonly name?: string | null } | null;
  readonly isMedicalFollowUp: boolean;
  readonly requiresApproval: boolean;
}

function toIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

export function buildAffiliateOverviewItem(params: {
  readonly cp: AffiliateEntityInput;
  readonly rawPeriods: readonly CoveragePeriodRecordInput[];
  readonly agg: RawAffiliateAggregateRow | undefined;
  readonly periodCountMap: ReadonlyMap<string, number>;
  readonly contractStartDate?: Date | string | null;
  readonly contractExpirationDate?: Date | string | null;
}): ContractAffiliateEventualityOverview {
  const { cp, rawPeriods, agg, periodCountMap, contractStartDate, contractExpirationDate } = params;
  const effectivePlan = cp.plan ?? cp.person?.plan ?? null;
  const planCoverage = Number(effectivePlan?.coverage ?? 0);

  const periodSnapshots: AffiliateCoveragePeriodSnapshot[] = rawPeriods.map(
    mapCoveragePeriodToSnapshot,
  );
  const activePeriod = resolveEffectiveCoverageSnapshot(
    periodSnapshots,
    planCoverage,
    contractStartDate,
    contractExpirationDate,
  );

  const activePeriodCount = activePeriod.id ? (periodCountMap.get(activePeriod.id) ?? 0) : 0;
  const totalValidEventualities = Number(agg?.total_valid ?? 0);
  const recent90dCount = Number(agg?.recent_90d_count ?? 0);

  const metrics: AffiliateEventualityMetrics = {
    totalValidEventualities,
    activeEventualitiesCount: Number(agg?.active_count ?? 0),
    closedEventualitiesCount: Number(agg?.closed_count ?? 0),
    recent90dCount,
    activePeriodCount,
    totalCost: Number(agg?.total_cost ?? 0),
    totalCoverageDeducted: Number(agg?.total_coverage_deducted ?? 0),
    totalReservedAmount: Number(agg?.total_reserved_amount ?? 0),
    lastEventualityAt: toIsoTimestamp(agg?.last_eventuality_at),
    byType: {
      [EventualityType.EMERGENCY]: Number(agg?.emergency_count ?? 0),
      [EventualityType.HOSPITALIZATION]: Number(agg?.hospitalization_count ?? 0),
      [EventualityType.APS]: Number(agg?.aps_count ?? 0),
      [EventualityType.CONSULTATION]: Number(agg?.consultation_count ?? 0),
      [EventualityType.STUDY]: Number(agg?.study_count ?? 0),
    },
  };

  const temperature = calculateAffiliateTemperature({
    recent90dCount,
    activePeriodCount,
    utilizationPct: activePeriod.utilizationPct,
    initialCoverage: activePeriod.initialCoverage,
    consumedCoverage: activePeriod.consumedCoverage,
    reservedCoverage: activePeriod.reservedCoverage,
    totalValidEventualities,
  });

  return {
    contractPersonId: cp.id,
    personId: cp.person.id,
    name: cp.person.name,
    typeIdentityCard: cp.person.typeIdentityCard,
    identityCard: cp.person.identityCard,
    role: cp.role,
    relationship: cp.relationship ?? null,
    isBillingOwner: cp.isBillingOwner,
    affiliationDate: cp.affiliationDate ? formatToISODateString(cp.affiliationDate) || null : null,
    planName: effectivePlan?.name ?? null,
    planCoverage,
    activePeriod,
    periods: periodSnapshots,
    metrics,
    temperature,
  };
}

export function buildContractEventualitiesSummary(
  affiliates: readonly ContractAffiliateEventualityOverview[],
): ContractEventualitiesSummary {
  const distribution: Record<RecurrenceTemperatureLevel, number> = {
    COLD: 0,
    WARM: 0,
    HOT: 0,
    CRITICAL: 0,
  };

  let totalInitialCoverage = 0;
  let totalConsumedCoverage = 0;
  let totalReservedCoverage = 0;
  let totalRemainingCoverage = 0;
  let totalValidEventualities = 0;
  let activeEventualitiesCount = 0;

  for (const affiliate of affiliates) {
    distribution[affiliate.temperature.level] += 1;
    totalInitialCoverage += affiliate.activePeriod.initialCoverage;
    totalConsumedCoverage += affiliate.activePeriod.consumedCoverage;
    totalReservedCoverage += affiliate.activePeriod.reservedCoverage;
    totalRemainingCoverage += affiliate.activePeriod.remainingCoverage;
    totalValidEventualities += affiliate.metrics.totalValidEventualities;
    activeEventualitiesCount += affiliate.metrics.activeEventualitiesCount;
  }

  const round2 = (n: number) => Number(n.toFixed(2));
  const initialRounded = round2(totalInitialCoverage);
  const consumedRounded = round2(totalConsumedCoverage);
  const reservedRounded = round2(totalReservedCoverage);

  return {
    totalAffiliates: affiliates.length,
    totalInitialCoverage: initialRounded,
    totalConsumedCoverage: consumedRounded,
    totalReservedCoverage: reservedRounded,
    totalRemainingCoverage: round2(totalRemainingCoverage),
    utilizationPct: calculateCoverageUtilizationPct(
      initialRounded,
      consumedRounded,
      reservedRounded,
    ),
    totalValidEventualities,
    activeEventualitiesCount,
    recurrentAffiliatesCount: distribution.HOT + distribution.CRITICAL,
    criticalAffiliatesCount: distribution.CRITICAL,
    temperatureDistribution: distribution,
  };
}

export function mapEventualityToAffiliateItem(
  e: EventualityItemEntityInput,
): ContractAffiliateEventualityItem {
  const doctorName = e.doctor
    ? [e.doctor.firstName, e.doctor.lastName].filter(Boolean).join(' ').trim() || null
    : null;

  return {
    id: e.id,
    claimNumber: e.claimNumber ?? null,
    type: e.type,
    status: e.status,
    clinicName: e.clinicName ?? null,
    admissionDate: toIsoTimestamp(e.admissionDate),
    dischargeDate: toIsoTimestamp(e.dischargeDate),
    createdAt: toIsoTimestamp(e.createdAt) ?? new Date().toISOString(),
    closedAt: toIsoTimestamp(e.closedAt),
    totalCost: Number(e.totalCost ?? 0),
    totalCoverageDeducted: Number(e.totalCoverageDeducted ?? 0),
    reservedCoverageAmount: Number(e.reservedCoverageAmount ?? 0),
    coveragePeriodId: e.coveragePeriodId,
    coveragePeriodNumber: e.coveragePeriod?.periodNumber ?? null,
    doctorName,
    medicalServiceName: e.medicalService?.name ?? null,
    isMedicalFollowUp: Boolean(e.isMedicalFollowUp),
    requiresApproval: Boolean(e.requiresApproval),
  };
}
