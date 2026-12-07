import { describe, expect, it, vi } from 'vitest';
import { EntityManager } from 'typeorm';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ExclusionSource } from '../../contracts/entities/exclusion-source.enum';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { tryAssignApsDefaultServiceOnClose } from './aps-default-service.helper';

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

describe('aps-default-service.helper', () => {
  const doctor = { id: 'doc-1', defaultMedicalServiceId: 'srv-aps-default' } as Doctor;

  it('assigns doctor.defaultMedicalServiceId when APS eventuality has null medicalServiceId and service is COVERED', async () => {
    const evt = {
      id: 'evt-aps-1',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: null,
    } as Eventuality;

    const em = buildEm({
      cp: {
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        plan: { id: 'plan-1', name: 'Oro' },
        contract: { id: 'c-1', affiliationDate: new Date('2025-01-01') },
      },
      medicalService: { id: 'srv-aps-default', name: 'Consulta APS', categoryId: 'cat-1' },
      planService: { waitingPeriodDays: 0, copayAmount: 0, copayPercentage: 0 },
      exclusions: [],
    });

    await tryAssignApsDefaultServiceOnClose(em, evt, doctor);
    expect(evt.medicalServiceId).toBe('srv-aps-default');
  });

  it('does NOT assign or throw when default service is NOT_IN_PLAN, EXCLUDED, or in WAITING_PERIOD', async () => {
    const baseCp = {
      id: 'cp-1',
      affiliationDate: new Date(),
      plan: { id: 'plan-1', name: 'Oro' },
      contract: { id: 'c-1', affiliationDate: new Date() },
    };

    const evtNotInPlan = {
      id: 'evt-1',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(
      buildEm({
        cp: baseCp,
        medicalService: { id: 'srv-aps-default', name: 'Consulta APS', categoryId: 'cat-1' },
        planService: null,
      }),
      evtNotInPlan,
      doctor,
    );
    expect(evtNotInPlan.medicalServiceId).toBeNull();

    const evtExcluded = {
      id: 'evt-2',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(
      buildEm({
        cp: baseCp,
        medicalService: { id: 'srv-aps-default', name: 'Consulta APS', categoryId: 'cat-1' },
        planService: { waitingPeriodDays: 0 },
        exclusions: [
          {
            medicalServiceId: 'srv-aps-default',
            serviceCategoryId: null,
            reason: 'Excluido',
            source: ExclusionSource.MANUAL,
          },
        ],
      }),
      evtExcluded,
      doctor,
    );
    expect(evtExcluded.medicalServiceId).toBeNull();

    const evtWaiting = {
      id: 'evt-3',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(
      buildEm({
        cp: baseCp,
        medicalService: { id: 'srv-aps-default', name: 'Consulta APS', categoryId: 'cat-1' },
        planService: { waitingPeriodDays: 60 },
      }),
      evtWaiting,
      doctor,
    );
    expect(evtWaiting.medicalServiceId).toBeNull();
  });

  it('does NOT overwrite existing medicalServiceId or fail when doctor/contractPerson/plan are missing', async () => {
    const evtWithSrv = {
      id: 'evt-existing',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: 'srv-explicit',
    } as Eventuality;
    const emNoCall = buildEm({});
    await tryAssignApsDefaultServiceOnClose(emNoCall, evtWithSrv, doctor);
    expect(evtWithSrv.medicalServiceId).toBe('srv-explicit');
    expect(emNoCall.getRepository).not.toHaveBeenCalled();

    const evtNoDoc = {
      id: 'evt-nodoc',
      type: EventualityType.APS,
      contractPersonId: 'cp-1',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(emNoCall, evtNoDoc, null);
    expect(evtNoDoc.medicalServiceId).toBeNull();

    const evtNoCp = {
      id: 'evt-nocp',
      type: EventualityType.APS,
      contractPersonId: 'cp-missing',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(buildEm({ cp: null }), evtNoCp, doctor);
    expect(evtNoCp.medicalServiceId).toBeNull();

    const evtNoPlan = {
      id: 'evt-noplan',
      type: EventualityType.APS,
      contractPersonId: 'cp-noplan',
      medicalServiceId: null,
    } as Eventuality;
    await tryAssignApsDefaultServiceOnClose(
      buildEm({ cp: { id: 'cp-noplan', plan: null, person: { plan: null } } }),
      evtNoPlan,
      doctor,
    );
    expect(evtNoPlan.medicalServiceId).toBeNull();
  });
});
