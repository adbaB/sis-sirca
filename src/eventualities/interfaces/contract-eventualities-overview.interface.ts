import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';

export type RecurrenceTemperatureLevel = 'COLD' | 'WARM' | 'HOT' | 'CRITICAL';

export interface AffiliateCoveragePeriodSnapshot {
  readonly id: string | null;
  readonly periodNumber: number;
  readonly startDate: string | null;
  readonly expirationDate: string | null;
  readonly status: 'ACTIVE' | 'CLOSED' | 'PROJECTED';
  readonly initialCoverage: number;
  readonly consumedCoverage: number;
  readonly reservedCoverage: number;
  readonly remainingCoverage: number;
  readonly utilizationPct: number;
  readonly isProjected: boolean;
}

export interface AffiliateRecurrenceTemperature {
  readonly level: RecurrenceTemperatureLevel;
  readonly score: number;
  readonly label: string;
  readonly reasons: readonly string[];
  readonly breakdown: {
    readonly recent90dScore: number;
    readonly periodFrequencyScore: number;
    readonly utilizationScore: number;
  };
}

export interface AffiliateEventualityMetrics {
  readonly totalValidEventualities: number;
  readonly activeEventualitiesCount: number;
  readonly closedEventualitiesCount: number;
  readonly recent90dCount: number;
  readonly activePeriodCount: number;
  readonly totalCost: number;
  readonly totalCoverageDeducted: number;
  readonly totalReservedAmount: number;
  readonly lastEventualityAt: string | null;
  readonly byType: Readonly<Record<EventualityType, number>>;
}

export interface ContractAffiliateEventualityOverview {
  readonly contractPersonId: string;
  readonly personId: string;
  readonly name: string;
  readonly typeIdentityCard: string;
  readonly identityCard: string;
  readonly role: string;
  readonly relationship: string | null;
  readonly isBillingOwner: boolean;
  readonly affiliationDate: string | null;
  readonly planName: string | null;
  readonly planCoverage: number;
  readonly activePeriod: AffiliateCoveragePeriodSnapshot;
  readonly periods: readonly AffiliateCoveragePeriodSnapshot[];
  readonly metrics: AffiliateEventualityMetrics;
  readonly temperature: AffiliateRecurrenceTemperature;
}

export interface ContractEventualitiesSummary {
  readonly totalAffiliates: number;
  readonly totalInitialCoverage: number;
  readonly totalConsumedCoverage: number;
  readonly totalReservedCoverage: number;
  readonly totalRemainingCoverage: number;
  readonly utilizationPct: number;
  readonly totalValidEventualities: number;
  readonly activeEventualitiesCount: number;
  readonly recurrentAffiliatesCount: number;
  readonly criticalAffiliatesCount: number;
  readonly temperatureDistribution: Readonly<Record<RecurrenceTemperatureLevel, number>>;
}

export interface ContractEventualitiesOverviewResponse {
  readonly contract: {
    readonly id: string;
    readonly code: string;
    readonly status: string;
    readonly contractType: string;
  };
  readonly summary: ContractEventualitiesSummary;
  readonly affiliates: readonly ContractAffiliateEventualityOverview[];
}

export interface ContractAffiliateEventualityItem {
  readonly id: string;
  readonly claimNumber: string | null;
  readonly type: EventualityType;
  readonly status: EventualityStatus;
  readonly clinicName: string | null;
  readonly admissionDate: string | null;
  readonly dischargeDate: string | null;
  readonly createdAt: string;
  readonly closedAt: string | null;
  readonly totalCost: number;
  readonly totalCoverageDeducted: number;
  readonly reservedCoverageAmount: number;
  readonly coveragePeriodId: string;
  readonly coveragePeriodNumber: number | null;
  readonly doctorName: string | null;
  readonly medicalServiceName: string | null;
  readonly isMedicalFollowUp: boolean;
  readonly requiresApproval: boolean;
}
