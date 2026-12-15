import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractCoveragePeriod } from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { Person } from '../../../persons/entities/person.entity';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FetchConsultationSpecialtiesHandler } from './fetchConsultationSpecialties.handler';

describe('FetchConsultationSpecialtiesHandler', () => {
  const createHandler = () => {
    const cpRepo = {
      findOne: vi.fn(),
      find: vi.fn().mockResolvedValue([]),
    } as unknown as Repository<ContractPerson>;
    const personRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    } as unknown as Repository<Person>;
    const periodRepo = {
      find: vi.fn().mockResolvedValue([]),
    } as unknown as Repository<ContractCoveragePeriod>;
    const eligibilityResolver = {
      buildAffiliateNextScreen: vi.fn(),
    } as unknown as ConsultationEligibilityResolverService;

    return {
      handler: new FetchConsultationSpecialtiesHandler(
        cpRepo,
        personRepo,
        periodRepo,
        eligibilityResolver,
      ),
      cpRepo,
      personRepo,
      periodRepo,
      eligibilityResolver,
    };
  };

  it('canHandle reconoce fetch_consultation_specialties y SCREEN_CONSULTATION_BENEFICIARY', () => {
    const { handler } = createHandler();
    expect(handler.canHandle({ data: { action: 'fetch_consultation_specialties' } })).toBe(true);
    expect(handler.canHandle({ screen: 'SCREEN_CONSULTATION_BENEFICIARY', data: {} })).toBe(true);
  });

  it('delega al resolver cuando el afiliado seleccionado está activo y fuera de carencia', async () => {
    const { handler, cpRepo, eligibilityResolver } = createHandler();
    vi.mocked(cpRepo.findOne).mockResolvedValue({
      id: 'cp-1',
      role: PersonRole.TITULAR,
      contract: { id: 'c-1', status: ContractStatus.ACTIVE },
      person: { id: 'p-1', name: 'Ana' },
    } as unknown as ContractPerson);
    vi.mocked(eligibilityResolver.buildAffiliateNextScreen).mockResolvedValue({
      status: 'READY',
      ok: true,
      response: { screen: 'SCREEN_CONSULTATION_SPECIALTY', data: { specialties: [] } },
    });

    const res = await handler.handle({
      contract_person_id: 'cp-1',
      doc_type: 'V',
      doc_number: '12345678',
    });
    expect(res.screen).toBe('SCREEN_CONSULTATION_SPECIALTY');
  });

  it('re-renderiza SCREEN_CONSULTATION_BENEFICIARY con has_error=true si Fairness bloquea al afiliado', async () => {
    const { handler, cpRepo, personRepo, periodRepo, eligibilityResolver } = createHandler();
    const cp = {
      id: 'cp-1',
      role: PersonRole.TITULAR,
      contract: { id: 'c-1', status: ContractStatus.ACTIVE, isInternalStaff: false },
      person: { id: 'p-1', name: 'Ana' },
      plan: { name: 'Integral' },
    } as unknown as ContractPerson;
    vi.mocked(cpRepo.findOne).mockResolvedValue(cp);
    vi.mocked(eligibilityResolver.buildAffiliateNextScreen).mockResolvedValue({
      status: 'BLOCKED',
      ok: false,
      title: 'Límite alcanzado',
      message: 'Alcanzó el tope mensual.',
    });
    vi.mocked(personRepo.findOne).mockResolvedValue({
      id: 'p-1',
      contractPersons: [cp],
    } as unknown as Person);
    vi.mocked(periodRepo.find).mockResolvedValue([
      { contractPersonId: 'cp-1', remainingCoverage: 100 },
    ] as unknown as ContractCoveragePeriod[]);

    const res = await handler.handle({
      contract_person_id: 'cp-1',
      doc_type: 'V',
      doc_number: '12345678',
    });
    expect(res.screen).toBe('SCREEN_CONSULTATION_BENEFICIARY');
    expect(res.data.has_error).toBe(true);
    expect(String(res.data.error_text)).toContain('tope mensual');
  });
});
