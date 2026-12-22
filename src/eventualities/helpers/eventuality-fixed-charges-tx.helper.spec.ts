import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import type { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityTypeFixedCharge } from '../entities/eventuality-type-fixed-charge.entity';
import {
  applyFixedChargesInTx,
  loadActiveFixedChargesInTx,
} from './eventuality-fixed-charges-tx.helper';

function createMockEm(charges: Partial<EventualityTypeFixedCharge>[]) {
  const fixedChargeRepo = {
    find: vi.fn().mockResolvedValue(charges),
  };
  const detailRepo = {
    create: vi.fn((payload: Record<string, unknown>) => ({ ...payload })),
    save: vi.fn(async (items: Record<string, unknown>[]) =>
      items.map((it, idx) => ({ id: `det-${idx + 1}`, ...it })),
    ),
  };
  const eventualityRepo = {
    save: vi.fn(async (evt: Eventuality) => evt),
  };

  const em = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === EventualityTypeFixedCharge) return fixedChargeRepo;
      if (entity === EventualityExtractionDetail) return detailRepo;
      if (entity === Eventuality) return eventualityRepo;
      throw new Error('Unexpected repository');
    }),
  } as unknown as EntityManager;

  return { em, fixedChargeRepo, detailRepo, eventualityRepo };
}

describe('eventuality-fixed-charges-tx.helper', () => {
  it('loads only active fixed charges for the given eventuality type ordered by sortOrder', async () => {
    const { em, fixedChargeRepo } = createMockEm([]);
    await loadActiveFixedChargesInTx(em, EventualityType.EMERGENCY);

    expect(fixedChargeRepo.find).toHaveBeenCalledWith({
      where: { eventualityType: EventualityType.EMERGENCY, isActive: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  });

  it('returns empty result without writing when no active fixed charges exist', async () => {
    const { em, detailRepo, eventualityRepo } = createMockEm([]);
    const coveragePeriodService = {
      updateLockedCoverageWithCap: vi.fn(),
    } as unknown as CoveragePeriodService;
    const eventuality = {
      id: 'evt-1',
      type: EventualityType.EMERGENCY,
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'ccp-1',
      appliedFactor: 2,
      totalCost: 0,
      reservedCoverageAmount: 0,
      totalCoverageDeducted: 0,
    } as Eventuality;

    const res = await applyFixedChargesInTx(em, {
      eventuality,
      coveragePeriodService,
      lockCoverage: true,
    });

    expect(res).toEqual({ details: [], addedCost: 0, addedCoverage: 0 });
    expect(detailRepo.save).not.toHaveBeenCalled();
    expect(eventualityRepo.save).not.toHaveBeenCalled();
    expect(coveragePeriodService.updateLockedCoverageWithCap).not.toHaveBeenCalled();
  });

  it('inserts FIXED_CHARGE items and locks coverage with cap on active eventualities', async () => {
    const { em, detailRepo, eventualityRepo } = createMockEm([
      {
        id: 'fc-1',
        eventualityType: EventualityType.EMERGENCY,
        category: ConsumptionCategory.SERVICIO,
        itemName: 'Derecho de Emergencia',
        quantity: 1,
        unitCost: 25,
        medicalServiceId: 'srv-em',
        isActive: true,
        sortOrder: 0,
      },
    ]);
    const coveragePeriodService = {
      updateLockedCoverageWithCap: vi.fn().mockResolvedValue({
        period: { remainingCoverage: 0 },
        actualLockedAmount: 40, // capped from 50
        excessAmount: 10,
      }),
    } as unknown as CoveragePeriodService;
    const eventuality = {
      id: 'evt-1',
      type: EventualityType.EMERGENCY,
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'ccp-1',
      appliedFactor: 2,
      totalCost: 10,
      reservedCoverageAmount: 20,
      totalCoverageDeducted: 20,
    } as Eventuality;

    const res = await applyFixedChargesInTx(em, {
      eventuality,
      coveragePeriodService,
      lockCoverage: true,
    });

    expect(detailRepo.save).toHaveBeenCalledTimes(1);
    expect(res.details).toHaveLength(1);
    expect(res.details[0].sourceType).toBe(ExtractionSourceType.FIXED_CHARGE);
    expect(res.details[0].status).toBe(ExtractionStatus.ADDED);
    expect(coveragePeriodService.updateLockedCoverageWithCap).toHaveBeenCalledWith(
      'ccp-1',
      20,
      70,
      em,
    );
    expect(eventuality.totalCost).toBe(35);
    expect(eventuality.reservedCoverageAmount).toBe(40);
    expect(eventuality.totalCoverageDeducted).toBe(40);
    expect(eventualityRepo.save).toHaveBeenCalledWith(eventuality);
    expect(res.addedCost).toBe(25);
    expect(res.addedCoverage).toBe(20);
  });

  it('inserts FIXED_CHARGE items and updates totalCost without locking coverage when PENDING_APPROVAL', async () => {
    const { em, detailRepo, eventualityRepo } = createMockEm([
      {
        id: 'fc-2',
        eventualityType: EventualityType.HOSPITALIZATION,
        category: ConsumptionCategory.SERVICIO,
        itemName: 'Admisión Hospitalaria',
        quantity: 1,
        unitCost: 50,
        medicalServiceId: 'srv-hosp',
        isActive: true,
        sortOrder: 0,
      },
    ]);
    const coveragePeriodService = {
      updateLockedCoverageWithCap: vi.fn(),
    } as unknown as CoveragePeriodService;
    const eventuality = {
      id: 'evt-hosp',
      type: EventualityType.HOSPITALIZATION,
      status: EventualityStatus.PENDING_APPROVAL,
      coveragePeriodId: 'ccp-1',
      appliedFactor: 2,
      totalCost: 0,
      reservedCoverageAmount: 0,
      totalCoverageDeducted: 0,
    } as Eventuality;

    const res = await applyFixedChargesInTx(em, {
      eventuality,
      coveragePeriodService,
      lockCoverage: false,
    });

    expect(detailRepo.save).toHaveBeenCalledTimes(1);
    expect(coveragePeriodService.updateLockedCoverageWithCap).not.toHaveBeenCalled();
    expect(eventuality.totalCost).toBe(50);
    expect(eventuality.reservedCoverageAmount).toBe(0);
    expect(eventuality.totalCoverageDeducted).toBe(0);
    expect(eventualityRepo.save).toHaveBeenCalledWith(eventuality);
    expect(res.addedCost).toBe(50);
    expect(res.addedCoverage).toBe(0);
  });
});
