import { describe, expect, it, vi } from 'vitest';
import { EntityManager } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ExclusionSource } from '../../contracts/entities/exclusion-source.enum';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { assertStudyExtractionServicesEligible } from './study-plan-guard.helper';

function buildEm(mocks: {
  cp?: unknown;
  medicalService?: unknown;
  planService?: unknown;
  exclusions?: unknown[];
}): EntityManager {
  const getRepository = vi.fn((entity: unknown) => {
    if (entity === ContractPerson) {
      return { findOne: vi.fn().mockResolvedValue(mocks.cp ?? null) };
    }
    if (entity === MedicalService) {
      return { findOne: vi.fn().mockResolvedValue(mocks.medicalService ?? null) };
    }
    if (entity === PlanService) {
      return { findOne: vi.fn().mockResolvedValue(mocks.planService ?? null) };
    }
    if (entity === ContractPersonExclusion) {
      return { find: vi.fn().mockResolvedValue(mocks.exclusions ?? []) };
    }
    return { findOne: vi.fn(), find: vi.fn().mockResolvedValue([]) };
  });
  return { getRepository } as unknown as EntityManager;
}

describe('study-plan-guard.helper', () => {
  const studyEventuality = {
    id: 'evt-study-1',
    type: EventualityType.STUDY,
    contractPersonId: 'cp-1',
  } as Eventuality;

  const baseCp = {
    id: 'cp-1',
    affiliationDate: new Date('2025-01-01'),
    plan: { id: 'plan-1', name: 'Oro' },
    contract: { id: 'c-1', affiliationDate: new Date('2025-01-01') },
  };

  it('rejects new or modified STUDY item with medicalServiceId NOT_IN_PLAN, EXCLUDED, or WAITING_PERIOD', async () => {
    const item = {
      itemName: 'Resonancia Cerebral',
      quantity: 1,
      unitCost: 120,
      category: ConsumptionCategory.SERVICIO,
      medicalServiceId: 'srv-out',
    };

    // NOT_IN_PLAN
    await expect(
      assertStudyExtractionServicesEligible(
        buildEm({
          cp: baseCp,
          medicalService: { id: 'srv-out', name: 'Resonancia Cerebral', categoryId: 'cat-img' },
          planService: null,
        }),
        studyEventuality,
        [item],
        new Map(),
      ),
    ).rejects.toThrow(InvalidDomainOperationException);

    // EXCLUDED
    await expect(
      assertStudyExtractionServicesEligible(
        buildEm({
          cp: baseCp,
          medicalService: { id: 'srv-out', name: 'Resonancia Cerebral', categoryId: 'cat-img' },
          planService: { waitingPeriodDays: 0 },
          exclusions: [
            {
              medicalServiceId: 'srv-out',
              serviceCategoryId: null,
              reason: 'Preexistencia',
              source: ExclusionSource.MANUAL,
            },
          ],
        }),
        studyEventuality,
        [item],
        new Map(),
      ),
    ).rejects.toThrow('EXCLUIDO');

    // WAITING_PERIOD
    await expect(
      assertStudyExtractionServicesEligible(
        buildEm({
          cp: { ...baseCp, affiliationDate: new Date() },
          medicalService: { id: 'srv-out', name: 'Resonancia Cerebral', categoryId: 'cat-img' },
          planService: { waitingPeriodDays: 90 },
        }),
        studyEventuality,
        [item],
        new Map(),
      ),
    ).rejects.toThrow('período de carencia');
  });

  it('allows COVERED service and ignores items without medicalServiceId, REMOVED items, unchanged items, and EMERGENCY/HOSPITALIZATION', async () => {
    const coveredEm = buildEm({
      cp: baseCp,
      medicalService: { id: 'srv-ok', name: 'Eco Abdominal', categoryId: 'cat-img' },
      planService: { waitingPeriodDays: 0 },
    });

    await expect(
      assertStudyExtractionServicesEligible(
        coveredEm,
        studyEventuality,
        [
          {
            itemName: 'Eco Abdominal',
            quantity: 1,
            unitCost: 40,
            category: ConsumptionCategory.SERVICIO,
            medicalServiceId: 'srv-ok',
          },
        ],
        new Map(),
      ),
    ).resolves.toBeUndefined();

    const noCallEm = buildEm({});
    const prevById = new Map<string, EventualityExtractionDetail>([
      [
        'det-1',
        { id: 'det-1', medicalServiceId: 'srv-prev' } as unknown as EventualityExtractionDetail,
      ],
    ]);

    await assertStudyExtractionServicesEligible(
      noCallEm,
      studyEventuality,
      [
        { itemName: 'Insumo manual', quantity: 1, category: ConsumptionCategory.MATERIAL },
        {
          itemName: 'Eliminado',
          quantity: 1,
          category: ConsumptionCategory.SERVICIO,
          status: ExtractionStatus.REMOVED,
          medicalServiceId: 'srv-removed',
        },
        {
          id: 'det-1',
          itemName: 'Sin cambio',
          quantity: 1,
          category: ConsumptionCategory.SERVICIO,
          medicalServiceId: 'srv-prev',
        },
      ],
      prevById,
    );
    expect(noCallEm.getRepository).not.toHaveBeenCalled();

    await assertStudyExtractionServicesEligible(
      noCallEm,
      { id: 'evt-emerg', type: EventualityType.EMERGENCY, contractPersonId: 'cp-1' } as Eventuality,
      [
        {
          itemName: 'Cualquier cosa',
          quantity: 1,
          category: ConsumptionCategory.SERVICIO,
          medicalServiceId: 'srv-any',
        },
      ],
      new Map(),
    );
    expect(noCallEm.getRepository).not.toHaveBeenCalled();
  });
});
