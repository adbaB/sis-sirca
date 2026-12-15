import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractPerson } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FetchConsultationDoctorsHandler } from './fetchConsultationDoctors.handler';

describe('FetchConsultationDoctorsHandler', () => {
  const createHandler = () => {
    const cpRepo = { findOne: vi.fn() } as unknown as Repository<ContractPerson>;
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
    const eligibilityResolver = {
      resolveCoveredDoctorsForAffiliate: vi.fn().mockResolvedValue([]),
    } as unknown as ConsultationEligibilityResolverService;

    return {
      handler: new FetchConsultationDoctorsHandler(cpRepo, fairnessService, eligibilityResolver),
      cpRepo,
      fairnessService,
      eligibilityResolver,
    };
  };

  it('canHandle reconoce fetch_consultation_doctors y SCREEN_CONSULTATION_SPECIALTY', () => {
    const { handler } = createHandler();
    expect(handler.canHandle({ data: { action: 'fetch_consultation_doctors' } })).toBe(true);
    expect(handler.canHandle({ screen: 'SCREEN_CONSULTATION_SPECIALTY', data: {} })).toBe(true);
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

    const res = await handler.handle({ contract_person_id: 'cp-1', specialty: 'Cardiología' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(res.data.has_error).toBe(true);
    expect(String(res.data.error_text)).toContain('2027-01-01');
  });

  it('retorna médicos filtrados por especialidad y plan en SCREEN_CONSULTATION_DOCTOR', async () => {
    const { handler, cpRepo, eligibilityResolver } = createHandler();
    vi.mocked(cpRepo.findOne).mockResolvedValue({
      id: 'cp-1',
      affiliationDate: new Date('2025-01-01'),
      contract: { status: ContractStatus.ACTIVE },
      plan: { id: 'plan-1', name: 'Integral' },
      person: { id: 'p-1' },
    } as unknown as ContractPerson);
    vi.mocked(eligibilityResolver.resolveCoveredDoctorsForAffiliate).mockResolvedValue([
      {
        id: 'doc-1',
        firstName: 'Elena',
        lastName: 'Rojas',
        specialty: 'Cardiología',
      },
    ] as unknown as Doctor[]);

    const res = await handler.handle({ contract_person_id: 'cp-1', specialty: 'Cardiología' });
    expect(eligibilityResolver.resolveCoveredDoctorsForAffiliate).toHaveBeenCalledWith(
      expect.anything(),
      'Cardiología',
    );
    expect(res.screen).toBe('SCREEN_CONSULTATION_DOCTOR');
    expect(res.data.doctors).toHaveLength(1);
    expect((res.data.doctors as Array<{ id: string }>)[0].id).toBe('doc-1');
  });
});
