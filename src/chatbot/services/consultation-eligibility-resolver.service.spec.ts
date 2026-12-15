import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson, PersonRole } from '../../contracts/entities/contract-person.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { PriorityTier } from '../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../eventualities/services/consultation-fairness.service';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { ConsultationEligibilityResolverService } from './consultation-eligibility-resolver.service';

describe('ConsultationEligibilityResolverService', () => {
  const createResolver = () => {
    const planServiceFind = vi.fn().mockResolvedValue([]);
    const exclusionFind = vi.fn().mockResolvedValue([]);
    const cpRepo = {
      manager: {
        getRepository: vi.fn((entity: unknown) => {
          if (entity === PlanService) return { find: planServiceFind };
          if (entity === ContractPersonExclusion) return { find: exclusionFind };
          return { find: vi.fn().mockResolvedValue([]) };
        }),
      },
    } as unknown as Repository<ContractPerson>;
    const doctorRepo = { find: vi.fn().mockResolvedValue([]) } as unknown as Repository<Doctor>;
    const eventualityRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    } as unknown as Repository<Eventuality>;
    const fairnessService = {
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        maxBookingDate: '2026-12-30',
        canBookNow: true,
        blockedReason: null,
        nextOpeningDate: null,
      }),
    } as unknown as ConsultationFairnessService;

    return {
      resolver: new ConsultationEligibilityResolverService(
        cpRepo,
        doctorRepo,
        eventualityRepo,
        fairnessService,
      ),
      doctorRepo,
      eventualityRepo,
      fairnessService,
      planServiceFind,
      exclusionFind,
    };
  };

  const sampleCp = {
    id: 'cp-1',
    role: PersonRole.TITULAR,
    affiliationDate: new Date('2025-01-01'),
    plan: { id: 'plan-1', name: 'Integral' },
    person: { id: 'p-1', name: 'María Pérez' },
  } as unknown as ContractPerson;

  it('dirige a SCREEN_CONSULTATION_MANAGE_EXISTING cuando hay cita futura y valida 24h', async () => {
    const { resolver, eventualityRepo } = createResolver();
    const in48h = new Date(Date.now() + 48 * 60 * 60 * 1000);
    vi.mocked(eventualityRepo.findOne).mockResolvedValueOnce({
      id: 'evt-1',
      claimNumber: '2026000888',
      doctorId: 'doc-1',
      admissionDate: in48h,
      doctor: { firstName: 'Carlos', lastName: 'López', specialty: 'Cardiología' },
    } as unknown as Eventuality);

    const res = await resolver.buildAffiliateNextScreen(sampleCp);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.response.screen).toBe('SCREEN_CONSULTATION_MANAGE_EXISTING');
      expect(res.response.data.can_reschedule).toBe(true);
      expect(res.response.data.eventuality_id).toBe('evt-1');
    }

    const in6h = new Date(Date.now() + 6 * 60 * 60 * 1000);
    vi.mocked(eventualityRepo.findOne).mockResolvedValueOnce({
      id: 'evt-2',
      claimNumber: '2026000889',
      doctorId: 'doc-1',
      admissionDate: in6h,
      doctor: { firstName: 'Carlos', lastName: 'López', specialty: 'Cardiología' },
    } as unknown as Eventuality);

    const resLocked = await resolver.buildAffiliateNextScreen(sampleCp);
    expect(resLocked.ok).toBe(true);
    if (resLocked.ok) {
      expect(resLocked.response.screen).toBe('SCREEN_CONSULTATION_MANAGE_EXISTING');
      expect(resLocked.response.data.can_reschedule).toBe(false);
      expect(String(resLocked.response.data.status_notice)).toContain('24 horas');
    }
  });

  it('filtra especialidades según PlanService y exclusiones del afiliado', async () => {
    const { resolver, doctorRepo, planServiceFind } = createResolver();
    vi.mocked(doctorRepo.find).mockResolvedValue([
      {
        id: 'doc-1',
        specialty: 'Cardiología',
        defaultMedicalServiceId: 'srv-1',
        defaultMedicalService: { id: 'srv-1', name: 'Consulta Card', categoryId: 'cat-1' },
      },
      {
        id: 'doc-2',
        specialty: 'Oftalmología',
        defaultMedicalServiceId: 'srv-2',
        defaultMedicalService: { id: 'srv-2', name: 'Consulta Oft', categoryId: 'cat-2' },
      },
    ] as unknown as Doctor[]);
    planServiceFind.mockResolvedValue([
      { medicalServiceId: 'srv-1', waitingPeriodDays: 0, copayAmount: 0, copayPercentage: 0 },
    ]);

    const res = await resolver.buildAffiliateNextScreen(sampleCp);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.response.screen).toBe('SCREEN_CONSULTATION_SPECIALTY');
      expect(res.response.data.specialties).toEqual([{ id: 'Cardiología', title: 'Cardiología' }]);
    }
  });
});
