import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { ContractCoveragePeriod } from '../../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson, PersonRole } from '../../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../../contracts/entities/contract.entity';
import { PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { Person } from '../../../persons/entities/person.entity';
import { ConsultationEligibilityResolverService } from '../../services/consultation-eligibility-resolver.service';
import { FetchConsultationAffiliatesHandler } from './fetchConsultationAffiliates.handler';

describe('FetchConsultationAffiliatesHandler', () => {
  const createHandler = () => {
    const personRepo = { findOne: vi.fn() } as unknown as Repository<Person>;
    const cpRepo = { find: vi.fn().mockResolvedValue([]) } as unknown as Repository<ContractPerson>;
    const periodRepo = {
      find: vi.fn().mockResolvedValue([]),
    } as unknown as Repository<ContractCoveragePeriod>;
    const fairnessService = {
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        canBookNow: true,
        nextOpeningDate: null,
      }),
    } as unknown as ConsultationFairnessService;
    const eligibilityResolver = {
      findActiveFutureAppointment: vi.fn().mockResolvedValue(null),
      buildAffiliateNextScreen: vi.fn().mockResolvedValue({
        status: 'READY',
        ok: true,
        response: {
          screen: 'SCREEN_CONSULTATION_SPECIALTY',
          data: { specialties: [{ id: 'Pediatría', title: 'Pediatría' }] },
        },
      }),
    } as unknown as ConsultationEligibilityResolverService;

    return {
      handler: new FetchConsultationAffiliatesHandler(
        personRepo,
        cpRepo,
        periodRepo,
        fairnessService,
        eligibilityResolver,
      ),
      personRepo,
      cpRepo,
      periodRepo,
      fairnessService,
      eligibilityResolver,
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

  it('notifica dentro del Flow si la cédula no existe, está SUSPENDED o en carencia de 7 días', async () => {
    const { handler, personRepo } = createHandler();

    vi.mocked(personRepo.findOne).mockResolvedValueOnce(null);
    const notFound = await handler.handle({ doc_type: 'V', doc_number: '9999999' });
    expect(notFound.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(notFound.data.has_error).toBe(true);
    expect(String(notFound.data.error_title)).toContain('no encontrada');

    vi.mocked(personRepo.findOne).mockResolvedValueOnce({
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
    const suspended = await handler.handle({ doc_type: 'V', doc_number: '12345678' });
    expect(suspended.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(suspended.data.has_error).toBe(true);
    expect(String(suspended.data.error_text)).toContain('SUSPENDIDO');

    vi.mocked(personRepo.findOne).mockResolvedValueOnce({
      id: 'p-2',
      contractPersons: [
        {
          id: 'cp-2',
          role: PersonRole.TITULAR,
          contract: {
            id: 'c-2',
            status: ContractStatus.ACTIVE,
            reactivationEligibleAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
          },
          person: { id: 'p-2', name: 'Luis Mora' },
        },
      ],
    } as unknown as Person);
    const grace = await handler.handle({ doc_type: 'V', doc_number: '87654321' });
    expect(grace.screen).toBe('SCREEN_CONSULTATION_IDENTIFICATION');
    expect(grace.data.has_error).toBe(true);
    expect(String(grace.data.error_text)).toContain('carencia de 7 días');
  });

  it('salta directo a la siguiente pantalla si hay un único afiliado elegible', async () => {
    const { handler, personRepo, periodRepo, eligibilityResolver } = createHandler();
    const singleCp = {
      id: 'cp-1',
      role: PersonRole.TITULAR,
      contract: { id: 'c-1', status: ContractStatus.ACTIVE, isInternalStaff: false },
      person: { id: 'p-1', name: 'Carlos Ruiz' },
      plan: { name: 'Plan Integral' },
    } as unknown as ContractPerson;

    vi.mocked(personRepo.findOne).mockResolvedValue({
      id: 'p-1',
      contractPersons: [singleCp],
    } as unknown as Person);
    vi.mocked(periodRepo.find).mockResolvedValue([
      { contractPersonId: 'cp-1', remainingCoverage: 500 },
    ] as unknown as ContractCoveragePeriod[]);

    const res = await handler.handle({ doc_type: 'v', doc_number: '12345678' });
    expect(eligibilityResolver.buildAffiliateNextScreen).toHaveBeenCalledWith(singleCp);
    expect(res.screen).toBe('SCREEN_CONSULTATION_SPECIALTY');
  });

  it('muestra SCREEN_CONSULTATION_BENEFICIARY cuando el titular tiene más de un afiliado con cobertura', async () => {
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
      { contractPersonId: 'cp-2', remainingCoverage: 300 },
    ] as unknown as ContractCoveragePeriod[]);

    const res = await handler.handle({ doc_type: 'v', doc_number: '12345678' });
    expect(res.screen).toBe('SCREEN_CONSULTATION_BENEFICIARY');
    expect(res.data.affiliates).toHaveLength(2);
    expect(res.data.has_error).toBe(false);
  });
});
