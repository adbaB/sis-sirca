import { EntityManager } from 'typeorm';
import type { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import { EventualityTypeFixedCharge } from '../entities/eventuality-type-fixed-charge.entity';
import { buildFixedChargeExtractionPayloads } from './eventuality-fixed-charges.helper';

export interface ApplyFixedChargesParams {
  readonly eventuality: Eventuality;
  readonly coveragePeriodService: CoveragePeriodService;
  readonly lockCoverage: boolean;
  readonly preloadedCharges?: readonly EventualityTypeFixedCharge[];
  readonly alreadyIncludedInTotalCost?: boolean;
}

export interface ApplyFixedChargesResult {
  readonly details: EventualityExtractionDetail[];
  readonly addedCost: number;
  readonly addedCoverage: number;
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

export async function loadActiveFixedChargesInTx(
  em: EntityManager,
  eventualityType: EventualityType,
): Promise<EventualityTypeFixedCharge[]> {
  const repo = em.getRepository(EventualityTypeFixedCharge);
  if (!repo || typeof repo.find !== 'function') return [];
  return repo.find({
    where: { eventualityType, isActive: true },
    order: { sortOrder: 'ASC', createdAt: 'ASC' },
  });
}

export async function applyFixedChargesInTx(
  em: EntityManager,
  params: ApplyFixedChargesParams,
): Promise<ApplyFixedChargesResult> {
  const { eventuality, coveragePeriodService, lockCoverage } = params;
  const charges =
    params.preloadedCharges ?? (await loadActiveFixedChargesInTx(em, eventuality.type));

  if (charges.length === 0) {
    return { details: [], addedCost: 0, addedCoverage: 0 };
  }

  const { payloads, totalFixedCost, totalFixedSalePrice } = buildFixedChargeExtractionPayloads(
    eventuality.id,
    charges,
    Number(eventuality.appliedFactor || 1),
  );

  const detailRepo = em.getRepository(EventualityExtractionDetail);
  const details = await detailRepo.save(payloads.map((p) => detailRepo.create(p)));

  let addedCoverage = 0;
  let shouldSaveEventuality = false;

  if (!params.alreadyIncludedInTotalCost && totalFixedCost > 0) {
    eventuality.totalCost = roundMoney(Number(eventuality.totalCost || 0) + totalFixedCost);
    shouldSaveEventuality = true;
  }

  if (lockCoverage && totalFixedSalePrice > 0) {
    const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
    const desiredLocked = roundMoney(oldLocked + totalFixedSalePrice);
    const capRes = await coveragePeriodService.updateLockedCoverageWithCap(
      eventuality.coveragePeriodId,
      oldLocked,
      desiredLocked,
      em,
    );
    addedCoverage = roundMoney(Math.max(0, capRes.actualLockedAmount - oldLocked));
    eventuality.reservedCoverageAmount = capRes.actualLockedAmount;
    eventuality.totalCoverageDeducted = capRes.actualLockedAmount;
    shouldSaveEventuality = true;
  }

  if (shouldSaveEventuality) {
    await em.getRepository(Eventuality).save(eventuality);
  }

  return {
    details,
    addedCost: totalFixedCost,
    addedCoverage,
  };
}
