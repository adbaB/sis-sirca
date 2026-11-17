import { describe, expect, it, vi } from 'vitest';
import { EntityManager } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ExclusionSource } from '../../contracts/entities/exclusion-source.enum';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import {
  assertServiceCoveredForAffiliation,
  calculateAffiliationDaysElapsed,
  evaluateServiceEligibility,
  formatEligibilityRejectionMessage,
} from './service-eligibility.helper';

describe('service-eligibility.helper', () => {
  const baseService = {
    id: 'srv-1',
    name: 'Consulta Cardiología',
    categoryId: 'cat-consultas',
  };

  const basePlanService = {
    waitingPeriodDays: 30,
    copayAmount: 5,
    copayPercentage: 10,
  };

  describe('calculateAffiliationDaysElapsed', () => {
    it('computes calendar UTC days elapsed and clamps negative values to 0', () => {
      const now = new Date('2026-11-16T15:00:00Z');
      expect(calculateAffiliationDaysElapsed('2026-10-17', now)).toBe(30);
      expect(calculateAffiliationDaysElapsed('2026-11-25', now)).toBe(0);
    });
  });

  describe('evaluateServiceEligibility', () => {
    const now = new Date('2026-11-16T12:00:00Z');

    it('returns NOT_IN_PLAN when planService is null', () => {
      const res = evaluateServiceEligibility({
        medicalService: baseService,
        planName: 'Plan Básico',
        planService: null,
        exclusions: [],
        affiliationDate: '2026-01-01',
        now,
      });

      expect(res).toEqual({
        status: 'NOT_IN_PLAN',
        medicalServiceId: 'srv-1',
        medicalServiceName: 'Consulta Cardiología',
        planName: 'Plan Básico',
      });
      if (res.status !== 'COVERED') {
        expect(formatEligibilityRejectionMessage(res)).toContain(
          'no se encuentra incluido en el plan',
        );
      }
    });

    it('returns EXCLUDED when direct medicalServiceId exclusion exists (prioritized over waiting period)', () => {
      const res = evaluateServiceEligibility({
        medicalService: baseService,
        planName: 'Plan Platino',
        planService: { waitingPeriodDays: 90, copayAmount: 0, copayPercentage: 0 },
        exclusions: [
          {
            medicalServiceId: 'srv-1',
            serviceCategoryId: 'cat-consultas',
            reason: 'Preexistencia cardiovascular declarada',
            source: ExclusionSource.AUTOMATIC,
          },
        ],
        affiliationDate: '2026-11-10',
        now,
      });

      expect(res.status).toBe('EXCLUDED');
      if (res.status === 'EXCLUDED') {
        expect(res.matchedBy).toBe('SERVICE');
        expect(res.reason).toBe('Preexistencia cardiovascular declarada');
        expect(formatEligibilityRejectionMessage(res)).toContain('EXCLUIDO');
      }
    });

    it('does NOT exclude other services in the same category when exclusion has medicalServiceId set', () => {
      const pediatrics = { id: 'srv-2', name: 'Consulta Pediatría', categoryId: 'cat-consultas' };
      const res = evaluateServiceEligibility({
        medicalService: pediatrics,
        planName: 'Plan Platino',
        planService: { waitingPeriodDays: 0, copayAmount: 0, copayPercentage: 0 },
        exclusions: [
          {
            medicalServiceId: 'srv-1',
            serviceCategoryId: 'cat-consultas',
            reason: 'Solo cardiología excluida',
            source: ExclusionSource.AUTOMATIC,
          },
        ],
        affiliationDate: '2026-01-01',
        now,
      });

      expect(res.status).toBe('COVERED');
    });

    it('returns EXCLUDED when category-wide exclusion exists (medicalServiceId is null)', () => {
      const res = evaluateServiceEligibility({
        medicalService: baseService,
        planName: 'Plan Platino',
        planService: basePlanService,
        exclusions: [
          {
            medicalServiceId: null,
            serviceCategoryId: 'cat-consultas',
            reason: 'Categoría excluida por auditoría',
            source: ExclusionSource.MANUAL,
          },
        ],
        affiliationDate: '2026-01-01',
        now,
      });

      expect(res.status).toBe('EXCLUDED');
      if (res.status === 'EXCLUDED') {
        expect(res.matchedBy).toBe('CATEGORY');
      }
    });

    it('returns WAITING_PERIOD when elapsed days < waitingPeriodDays', () => {
      const res = evaluateServiceEligibility({
        medicalService: baseService,
        planName: 'Plan Platino',
        planService: basePlanService,
        exclusions: [],
        affiliationDate: '2026-11-01',
        now,
      });

      expect(res.status).toBe('WAITING_PERIOD');
      if (res.status === 'WAITING_PERIOD') {
        expect(res.remainingWaitingPeriodDays).toBe(15);
        expect(res.effectiveDate.toISOString().slice(0, 10)).toBe('2026-12-01');
        expect(formatEligibilityRejectionMessage(res)).toContain('período de carencia');
      }
    });

    it('returns COVERED when elapsed days >= waitingPeriodDays and no exclusions match', () => {
      const res = evaluateServiceEligibility({
        medicalService: baseService,
        planName: 'Plan Platino',
        planService: basePlanService,
        exclusions: [],
        affiliationDate: '2026-10-17',
        now,
      });

      expect(res).toEqual({
        status: 'COVERED',
        medicalServiceId: 'srv-1',
        medicalServiceName: 'Consulta Cardiología',
        waitingPeriodDays: 30,
        copayAmount: 5,
        copayPercentage: 10,
      });
    });
  });

  describe('assertServiceCoveredForAffiliation', () => {
    function buildMockEm(overrides: {
      medicalService?: unknown;
      planService?: unknown;
      exclusions?: unknown[];
    }) {
      const repos: Record<
        string,
        { findOne?: ReturnType<typeof vi.fn>; find?: ReturnType<typeof vi.fn> }
      > = {
        MedicalService: { findOne: vi.fn().mockResolvedValue(overrides.medicalService ?? null) },
        PlanService: { findOne: vi.fn().mockResolvedValue(overrides.planService ?? null) },
        ContractPersonExclusion: { find: vi.fn().mockResolvedValue(overrides.exclusions ?? []) },
      };
      return {
        getRepository: vi.fn((entity: { name?: string }) => repos[entity.name || '']),
      } as unknown as EntityManager;
    }

    const baseCp = {
      id: 'cp-1',
      affiliationDate: new Date('2026-01-01'),
      plan: { id: 'plan-1', name: 'Plan Oro' },
      contract: { id: 'c-1', affiliationDate: new Date('2026-01-01') },
    } as unknown as ContractPerson;

    it('throws EntityNotFoundException when medical service does not exist', async () => {
      const em = buildMockEm({ medicalService: null });
      await expect(assertServiceCoveredForAffiliation(em, baseCp, 'missing-srv')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('throws InvalidDomainOperationException when service is excluded', async () => {
      const em = buildMockEm({
        medicalService: baseService,
        planService: basePlanService,
        exclusions: [
          {
            medicalServiceId: 'srv-1',
            reason: 'Exclusión médica declarada',
            source: ExclusionSource.AUTOMATIC,
          },
        ],
      });

      await expect(assertServiceCoveredForAffiliation(em, baseCp, 'srv-1')).rejects.toThrow(
        InvalidDomainOperationException,
      );
    });

    it('returns medicalService when service is covered', async () => {
      const em = buildMockEm({
        medicalService: baseService,
        planService: basePlanService,
        exclusions: [],
      });

      const srv = await assertServiceCoveredForAffiliation(em, baseCp, 'srv-1');
      expect(srv).toEqual(baseService);
    });
  });
});
