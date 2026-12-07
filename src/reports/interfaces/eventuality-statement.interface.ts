import { CoveragePeriodStatus } from '../../contracts/entities/contract-coverage-period.entity';
import { PersonRole } from '../../contracts/entities/contract-person.entity';
import { MovementCategory } from '../../eventualities/entities/eventuality-movement.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';

export interface StatementPeriodInput {
  readonly id: string;
  readonly contractId: string;
  readonly contractCode: string;
  readonly portfolioName: string;
  readonly contractPersonId: string;
  readonly personId: string;
  readonly identityCard: string;
  readonly personName: string;
  readonly role: PersonRole;
  readonly planName: string;
  readonly periodNumber: number;
  readonly startDate: Date | string;
  readonly expirationDate: Date | string;
  readonly status: CoveragePeriodStatus;
  readonly initialCoverage: number;
  readonly reservedCoverage: number;
  readonly consumedCoverage: number;
  readonly remainingCoverage: number;
}

export interface DetailedEventualityInput {
  readonly id: string;
  readonly coveragePeriodId: string;
  readonly claimNumber?: string | null;
  readonly type: EventualityType;
  readonly status: EventualityStatus;
  readonly clinicName?: string | null;
  readonly doctorName?: string | null;
  readonly totalCost: number;
  readonly totalCoverageDeducted: number;
  readonly reservedCoverageAmount: number;
  readonly createdAt: Date;
}

export interface DetailedMovementInput {
  readonly id: string;
  readonly eventualityId: string;
  readonly coveragePeriodId: string;
  readonly category: MovementCategory;
  readonly description: string;
  readonly costAmount: number;
  readonly coverageDeductedAmount: number;
  readonly consumesLimit: boolean;
  readonly createdAt: Date;
}

export interface TypeBreakdownBucket {
  readonly count: number;
  readonly coveredAmount: number;
  readonly totalCost: number;
  readonly patientExcess: number;
}

export interface GeneralStatementRow {
  readonly periodId: string;
  readonly contractCode: string;
  readonly portfolioName: string;
  readonly identityCard: string;
  readonly personName: string;
  readonly roleLabel: string;
  readonly planName: string;
  readonly periodLabel: string;
  readonly statusLabel: string;
  readonly initialCoverage: number;
  readonly reservedCoverage: number;
  readonly consumedCoverage: number;
  readonly remainingCoverage: number;
  readonly usagePercentage: number;
  readonly eventualityCount: number;
  readonly totalCost: number;
  readonly patientExcessTotal: number;
  readonly byType: Record<EventualityType, TypeBreakdownBucket>;
}

export interface GeneralTypeSummaryItem {
  readonly type: EventualityType;
  readonly label: string;
  readonly count: number;
  readonly totalCost: number;
  readonly totalCovered: number;
  readonly totalPatientExcess: number;
  readonly percentageOfConsumed: number;
}

export interface GeneralStatementResult {
  readonly rows: readonly GeneralStatementRow[];
  readonly typeSummary: readonly GeneralTypeSummaryItem[];
  readonly totals: {
    readonly periodCount: number;
    readonly initialCoverageTotal: number;
    readonly reservedCoverageTotal: number;
    readonly consumedCoverageTotal: number;
    readonly remainingCoverageTotal: number;
    readonly patientExcessTotal: number;
    readonly eventualityCountTotal: number;
    readonly byTypeTotals: Record<EventualityType, TypeBreakdownBucket>;
  };
}

export interface DetailedMovementRow {
  readonly id: string;
  readonly eventualityId: string;
  readonly category: MovementCategory;
  readonly categoryLabel: string;
  readonly description: string;
  readonly costAmount: number;
  readonly coverageDeductedAmount: number;
  readonly consumesLimit: boolean;
  readonly dateFormatted: string;
  readonly runningRemainingBalance: number;
}

export interface DetailedEventualityRow {
  readonly id: string;
  readonly claimNumber: string;
  readonly type: EventualityType;
  readonly typeLabel: string;
  readonly status: EventualityStatus;
  readonly statusLabel: string;
  readonly dateFormatted: string;
  readonly providerLabel: string;
  readonly totalCost: number;
  readonly totalCoverageDeducted: number;
  readonly reservedCoverageAmount: number;
  readonly patientExcessAmount: number;
  readonly closingRemainingBalance: number;
  readonly movements: readonly DetailedMovementRow[];
}

export interface DetailedPeriodBlock {
  readonly periodId: string;
  readonly contractCode: string;
  readonly portfolioName: string;
  readonly identityCard: string;
  readonly personName: string;
  readonly roleLabel: string;
  readonly planName: string;
  readonly periodLabel: string;
  readonly statusLabel: string;
  readonly initialCoverage: number;
  readonly openingBalance: number;
  readonly reservedCoverage: number;
  readonly consumedCoverage: number;
  readonly remainingCoverage: number;
  readonly totalDeductedInMovements: number;
  readonly eventualities: readonly DetailedEventualityRow[];
}

export interface DetailedStatementResult {
  readonly blocks: readonly DetailedPeriodBlock[];
  readonly grandTotals: {
    readonly totalPeriods: number;
    readonly totalEventualities: number;
    readonly totalMovements: number;
    readonly totalCost: number;
    readonly totalCovered: number;
    readonly totalReserved: number;
    readonly totalPatientExcess: number;
  };
}
