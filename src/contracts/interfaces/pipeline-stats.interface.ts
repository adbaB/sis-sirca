export interface PipelineTotals {
  totalPipeline: number;
  totalCollected: number;
  totalPending: number;
  totalRetention?: number;
  baseRecurring?: number;
  inclusionAmount?: number;
  inclusionCount?: number;
  subscriptionAmount?: number;
  subscriptionCount?: number;
}

export interface PipelineCounts {
  pending: number;
  rejected: number;
  partial: number;
  paid: number;
}

export interface PipelineComparisonSegment {
  stats: PipelineTotals;
  counts: PipelineCounts;
  contractsCount: number;
}

export interface PipelineComparison {
  active: PipelineComparisonSegment;
  inactive: PipelineComparisonSegment;
}

export interface PipelineStatsResult {
  stats: PipelineTotals;
  counts: PipelineCounts;
  comparison?: PipelineComparison;
}
