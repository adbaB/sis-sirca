import type { Doctor } from '../../doctors/entities/doctor.entity';
import type {
  BookingChannel,
  BookingPool,
  PriorityTier,
} from '../enums/consultation-fairness.enum';
import type { EventualityStatus } from '../enums/eventuality.enum';

export interface FairnessConfig {
  readonly enabled: boolean;
  readonly windowDays: number;
  readonly lowMaxCount: number;
  readonly mediumMaxCount: number;
  readonly horizonLowDays: number;
  readonly horizonMediumDays: number;
  readonly horizonHighDays: number;
  readonly monthlyCap: number;
  readonly maxActiveFuture: number;
  readonly reservedPct: number;
  readonly releaseHours: number;
}

export interface AffiliateConsultationRecord {
  readonly admissionDate: Date | string | null | undefined;
  readonly status: EventualityStatus;
  readonly isMedicalFollowUp?: boolean | null;
}

export interface AffiliateFairnessMetrics {
  readonly priorityTier: PriorityTier;
  readonly count90d: number;
  readonly monthlyCount: number;
  readonly activeFutureCount: number;
  readonly horizonDays: number;
  readonly maxBookingDate: string;
  readonly canBookNow: boolean;
  readonly blockedReason: string | null;
  readonly nextOpeningDate: string | null;
}

export interface EvaluateFairnessBookingInput {
  readonly history: readonly AffiliateConsultationRecord[];
  readonly now: Date;
  readonly scheduledAt: Date | string;
  readonly slotInReservedBlock: boolean;
  readonly bookingChannel: BookingChannel;
  readonly isMedicalFollowUp: boolean;
  readonly overrideFairness?: boolean;
  readonly fairnessOverrideReason?: string;
  readonly hasOverridePermission?: boolean;
  readonly config: FairnessConfig;
}

export interface FairnessBookingEvaluation {
  readonly allowed: boolean;
  readonly isPermissionError?: boolean;
  readonly reason?: string;
  readonly nextOpeningDate: string | null;
  readonly priorityTier: PriorityTier;
  readonly bookingPool: BookingPool;
  readonly overrideApplied: boolean;
}

export interface AcquireFairnessLockInput {
  readonly contractPersonId: string;
  readonly doctor: Doctor;
  readonly scheduledAt: string;
  readonly bookingChannel?: BookingChannel;
  readonly isMedicalFollowUp?: boolean;
  readonly parentEventualityId?: string | null;
  readonly serviceRequestIds?: readonly string[];
  readonly overrideFairness?: boolean;
  readonly fairnessOverrideReason?: string;
  readonly excludeEventualityId?: string;
}

export interface FairnessLockEvaluationResult extends FairnessBookingEvaluation {
  readonly bookingChannel: BookingChannel;
  readonly isMedicalFollowUp: boolean;
}
