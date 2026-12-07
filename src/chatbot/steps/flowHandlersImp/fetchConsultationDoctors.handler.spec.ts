import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractPersonExclusion } from '../../../contracts/entities/contract-person-exclusion.entity';
import { ContractPerson } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { PlanService } from '../../../plans/entities/plan-service.entity';
import { FetchConsultationDoctorsHandler } from './fetchConsultationDoctors.handler';

describe('FetchConsultationDoctorsHandler', () => {
  const createHandler = () => {
    const planServiceFind = vi.fn().mockResolvedValue([]);
    const exclusionFind = vi.fn().mockResolvedValue([]);
    const cpRepo = {
      findOne: vi.fn(),
      manager: {
        getRepository: vi.fn((entity: unknown) => {
          if (entity === PlanService) return { find: planServiceFind };
          if (entity === ContractPersonExclusion) return { find: exclusionFind };
          return { find: vi.fn().mockResolvedValue([]) };
        }),
      },
    } as unknown as Repository<ContractPerson>;
    const doctorRepo = { find: vi.fn().mockResolvedValue([]) } as unknown as Repository<Doctor>;
    const fairnessService = {
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        maxBookingDate: '2026-12-29',
        canBookNow: true,
        blockedReason: null,
        nextOpeningDate: null,
      }),
    } as unknown as ConsultationFairnessService;

    return {
      handler: new FetchConsultationDoctorsHandler(cpRepo, doctorRepo, fairnessService),
      cpRepo,
      doctorRepo,
      fairnessService,
      planServiceFind,
      exclusionFind,
    };
  };

  it('canHandle reconoce fetch_consultation_doctors', () => {
    const { handler } = createHandler();
    expect(handler.canHandle({ data: { action: 'fetch_consultation_doctors' } })).toBe(true);
    expect(handler.canHandle({ screen: 'SCREEN_CONSULTATION_BENEFICIARY', data: {} })).toBe(true);
  });

  it('bloquea con nextOpeningDate si Fairness indica canBookNow=false', async () => {
    const { handler, cpRepo, fairnessService } = createHandler();
    vi.mocked(cpRepo.findOne).mockResolvedValue({
      id: 'cp-1',
      contract: { status: ContractStatus.ACTIVE },
      person: { id: 'p-1' },
    } as unknown as ContractPerson);
    vi.mocked(fairnessService.getFairnessStatus).mockResolvedValue({
      priorityTier: PriorityTier.HIGH,
      horizonDays: 7,
      maxBookingDate: '2026-12-06',
      canBookNow: false,
      blockedReason: 'Has alcanzado el límite mensual de 2 consultas.',
      nextOpeningDate: '2027-01-01',
    } as never);

    const res = await handler.handle({ contract_person_id: 'cp-1' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_BENEFICIARY');
    expect(res.data.error).toBe(true);
    expect(String(res.data.error_message)).toContain('2027-01-01');
  });

  it('filtra médicos por cobertura de plan y retorna SCREEN_CONSULTATION_DOCTOR_DATE', async () => {
    const { handler, cpRepo, doctorRepo, planServiceFind } = createHandler();
    vi.mocked(cpRepo.findOne).mockResolvedValue({
      id: 'cp-1',
      affiliationDate: new Date('2025-01-01'),
      contract: { status: ContractStatus.ACTIVE },
      plan: { id: 'plan-1', name: 'Integral' },
      person: { id: 'p-1' },
    } as unknown as ContractPerson);
    vi.mocked(doctorRepo.find).mockResolvedValue([
      {
        id: 'doc-1',
        firstName: 'Elena',
        lastName: 'Rojas',
        specialty: 'Cardiología',
        defaultMedicalServiceId: 'srv-1',
        defaultMedicalService: { id: 'srv-1', name: 'Consulta Cardiología', categoryId: 'cat-1' },
      },
      {
        id: 'doc-2',
        firstName: 'Luis',
        lastName: 'Méndez',
        specialty: 'Dermatología',
        defaultMedicalServiceId: 'srv-2',
        defaultMedicalService: { id: 'srv-2', name: 'Consulta Derma', categoryId: 'cat-2' },
      },
    ] as unknown as Doctor[]);
    planServiceFind.mockResolvedValue([
      { medicalServiceId: 'srv-1', waitingPeriodDays: 0, copayAmount: 0, copayPercentage: 0 },
    ]);

    const res = await handler.handle({ contract_person_id: 'cp-1', specialty: 'ALL' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_DOCTOR_DATE');
    expect(res.data.doctors).toHaveLength(1);
    expect((res.data.doctors as Array<{ id: string }>)[0].id).toBe('doc-1');
    expect(res.data.max_booking_date).toBe('2026-12-29');
  });
});
