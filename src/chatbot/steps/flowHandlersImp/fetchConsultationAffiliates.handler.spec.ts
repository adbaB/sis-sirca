import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractCoveragePeriod } from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { Person } from '../../../persons/entities/person.entity';
import { FetchConsultationAffiliatesHandler } from './fetchConsultationAffiliates.handler';

describe('FetchConsultationAffiliatesHandler', () => {
  const createHandler = () => {
    const personRepo = { findOne: vi.fn() } as unknown as Repository<Person>;
    const cpRepo = { find: vi.fn().mockResolvedValue([]) } as unknown as Repository<ContractPerson>;
    const periodRepo = {
      find: vi.fn().mockResolvedValue([]),
    } as unknown as Repository<ContractCoveragePeriod>;
    const doctorRepo = {
      find: vi
        .fn()
        .mockResolvedValue([{ specialty: 'Medicina General' }, { specialty: 'Pediatría' }]),
    } as unknown as Repository<Doctor>;
    const fairnessService = {
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        canBookNow: true,
        nextOpeningDate: null,
      }),
    } as unknown as ConsultationFairnessService;

    return {
      handler: new FetchConsultationAffiliatesHandler(
        personRepo,
        cpRepo,
        periodRepo,
        doctorRepo,
        fairnessService,
      ),
      personRepo,
      cpRepo,
      periodRepo,
      doctorRepo,
      fairnessService,
    };
  };

  it('canHandle reconoce fetch_consultation_affiliates y SCREEN_CONSULTATION_IDENTIFICATION', () => {
    const { handler } = createHandler();
    expect(handler.canHandle({ data: { action: 'fetch_consultation_affiliates' } })).toBe(true);
    expect(handler.canHandle({ screen: 'SCREEN_CONSULTATION_IDENTIFICATION', data: {} })).toBe(
      true,
    );
    expect(handler.canHandle({ data: { action: 'fetch_invoices' } })).toBe(false);
  });

  it('retorna error si el contrato está SUSPENDED', async () => {
    const { handler, personRepo } = createHandler();
    vi.mocked(personRepo.findOne).mockResolvedValue({
      id: 'p-1',
      contractPersons: [
        {
          id: 'cp-1',
          role: PersonRole.TITULAR,
          contract: { id: 'c-1', status: ContractStatus.SUSPENDED },
          person: { id: 'p-1', name: 'Ana Gómez' },
        },
      ],
    } as unknown as Person);

    const res = await handler.handle({ doc_type: 'V', doc_number: '12345678' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(res.data.error).toBe(true);
    expect(String(res.data.error_message)).toContain('SUSPENDIDO');
  });

  it('retorna afiliados activos con cobertura (o personal interno) y especialidades', async () => {
    const { handler, personRepo, cpRepo, periodRepo } = createHandler();
    const titularCp = {
      id: 'cp-1',
      role: PersonRole.TITULAR,
      isBillingOwner: true,
      contract: { id: 'c-1', status: ContractStatus.ACTIVE, isInternalStaff: false },
      person: { id: 'p-1', name: 'Carlos Ruiz' },
      plan: { name: 'Plan Integral' },
    } as unknown as ContractPerson;
    const childCp = {
      id: 'cp-2',
      role: PersonRole.AFILIADO,
      contract: { id: 'c-1', status: ContractStatus.ACTIVE, isInternalStaff: false },
      person: { id: 'p-2', name: 'Lucía Ruiz' },
      plan: { name: 'Plan Integral' },
    } as unknown as ContractPerson;

    vi.mocked(personRepo.findOne).mockResolvedValue({
      id: 'p-1',
      contractPersons: [titularCp],
    } as unknown as Person);
    vi.mocked(cpRepo.find).mockResolvedValue([titularCp, childCp]);
    vi.mocked(periodRepo.find).mockResolvedValue([
      { contractPersonId: 'cp-1', remainingCoverage: 500 },
      { contractPersonId: 'cp-2', remainingCoverage: 0 },
    ] as unknown as ContractCoveragePeriod[]);

    const res = await handler.handle({ doc_type: 'v', doc_number: '12345678' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_BENEFICIARY');
    expect(res.data.affiliates).toHaveLength(1);
    expect((res.data.affiliates as Array<{ id: string }>)[0].id).toBe('cp-1');
    expect((res.data.specialties as Array<{ id: string }>).map((s) => s.id)).toEqual([
      'ALL',
      'Medicina General',
      'Pediatría',
    ]);
  });
});
