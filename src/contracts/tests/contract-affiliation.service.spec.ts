import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { InvoiceService } from '../../billing/invoices/services/invoice.service';
import { Person, PersonStatus, TypeIdentityCard } from '../../persons/entities/person.entity';
import { PersonsService } from '../../persons/services/persons.service';
import { PlansService } from '../../plans/services/plans.service';
import { Plan } from '../../plans/entities/plan.entity';
import { CreateBeneficiaryDto } from '../dto/create-beneficiary.dto';
import { UpdateBeneficiaryDto } from '../dto/update-beneficiary.dto';
import { BulkUpdateBeneficiaryItemDto } from '../dto/bulk-update-beneficiaries.dto';
import { AffiliationHistory } from '../entities/affiliation-history.entity';
import { ContractPerson, Parentesco, PersonRole } from '../entities/contract-person.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { HealthCategory, HealthDeclaration } from '../entities/health-declaration.entity';
import { ContractPersonExclusion } from '../entities/contract-person-exclusion.entity';

import { AffiliationAction } from '../enums/affiliation-action.enum';
import { ContractAffiliationService } from '../services/contract-affiliation.service';
import { HealthExclusionsService } from '../services/health-exclusions.service';

describe('ContractAffiliationService', () => {
  let service: ContractAffiliationService;
  let contractsRepository: jest.Mocked<Repository<Contract>>;
  let contractPersonsRepository: jest.Mocked<Repository<ContractPerson>>;
  let personsService: jest.Mocked<PersonsService>;
  let invoiceService: jest.Mocked<InvoiceService>;
  let plansService: jest.Mocked<PlansService>;
  let healthExclusionsService: jest.Mocked<HealthExclusionsService>;
  let mockManager: Record<string, unknown>;
  let mockQr: Record<string, unknown>;

  beforeEach(async () => {
    const mockQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue(undefined),
    };

    mockManager = {
      getRepository: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn().mockResolvedValue(true),
      update: jest.fn().mockResolvedValue(true),
      createQueryBuilder: jest.fn().mockReturnValue(mockQb),
    };

    mockQr = {
      isTransactionActive: false,
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = true;
      }),
      commitTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      rollbackTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      release: jest.fn().mockResolvedValue(undefined),
      manager: mockManager,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractAffiliationService,
        {
          provide: getRepositoryToken(Contract),
          useValue: {
            update: jest.fn(),
            findOne: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(ContractPerson),
          useValue: {
            findOne: jest.fn(),
            find: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: DataSource,
          useValue: {
            createQueryRunner: jest.fn().mockReturnValue(mockQr),
          },
        },
        {
          provide: PersonsService,
          useValue: {
            create: jest.fn(),
            findByIdentityCard: jest.fn(),
            findByIdentityCardOnly: jest.fn(),
            findPNsByTitularIdentityCard: jest.fn(),
            update: jest.fn(),
          },
        },
        {
          provide: InvoiceService,
          useValue: {
            removeAffiliateLineFromActiveInvoice: jest.fn(),
            addAffiliateInclusionLineToActiveInvoice: jest.fn(),
            updatePlanLineOnActiveInvoice: jest.fn(),
          },
        },
        {
          provide: PlansService,
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: HealthExclusionsService,
          useValue: {
            detectAndPersistExclusions: jest.fn().mockResolvedValue([]),
            replaceExclusions: jest.fn().mockResolvedValue([]),
            resyncAutomaticExclusions: jest.fn().mockResolvedValue([]),
            findByContractPerson: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    service = module.get<ContractAffiliationService>(ContractAffiliationService);
    contractsRepository = module.get(getRepositoryToken(Contract));
    contractPersonsRepository = module.get(getRepositoryToken(ContractPerson));
    personsService = module.get(PersonsService);
    invoiceService = module.get(InvoiceService);
    plansService = module.get(PlansService);
    healthExclusionsService = module.get(HealthExclusionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('addBeneficiary', () => {
    const mockContract = { id: 'contract-1', code: 'SIR-001', status: ContractStatus.ACTIVE };
    const mockPlan = { id: 'plan-1', name: 'Plan Básico', amount: 30 };
    const dto: CreateBeneficiaryDto = {
      name: 'Maria',
      typeIdentityCard: TypeIdentityCard.V,
      identityCard: '12345678',
      role: PersonRole.AFILIADO,
      planId: 'plan-1',
      isBillingOwner: false,
      contractId: 'contract-1',
    };
    const mockCreated = {
      id: 'p-1',
      name: 'Maria',
      identityCard: '12345678',
      typeIdentityCard: TypeIdentityCard.V,
    } as Person;

    it('should throw NotFoundException if contract not found', async () => {
      const mockContractRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockContractRepo);

      await expect(service.addBeneficiary('invalid-contract', dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw BadRequestException if AFILIADO has no planId', async () => {
      const mockContractRepo = { findOne: jest.fn().mockResolvedValue(mockContract) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockContractRepo);

      await expect(
        service.addBeneficiary('contract-1', { ...dto, planId: '' as unknown as string }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully affiliate a new person and record history and inclusion line', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(null), // not already affiliated to this contract
        find: jest.fn().mockResolvedValue([]), // not active in any other contract
        create: jest.fn().mockImplementation((val) => ({ id: 'cp-new', ...val })),
        save: jest.fn().mockImplementation(async (val) => val),
      };
      const mockHistoryRepo = {
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };
      const mockHdRepo = {
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return mockHistoryRepo;
        if (entity === HealthDeclaration) return mockHdRepo;
        if (entity === ContractPersonExclusion) return { create: jest.fn(), save: jest.fn() };
        return {};
      });

      plansService.findOne.mockResolvedValue(mockPlan as unknown as Plan);
      personsService.findByIdentityCard.mockResolvedValue(null);
      personsService.create.mockResolvedValue(mockCreated);

      const res = await service.addBeneficiary('contract-1', dto);

      expect(res).toEqual(mockCreated);
      expect(personsService.create).toHaveBeenCalled();
      expect(mockCpRepo.save).toHaveBeenCalled();
      expect(healthExclusionsService.detectAndPersistExclusions).toHaveBeenCalled();
      expect(mockHistoryRepo.save).toHaveBeenCalled();

      expect(invoiceService.addAffiliateInclusionLineToActiveInvoice).toHaveBeenCalledWith(
        'contract-1',
        mockCreated,
        mockPlan,
        mockManager,
      );
    });

    it('should propagate affiliationReason from migrateFromInactiveContracts to AffiliationHistory', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      const inactiveCp = {
        id: 'cp-inactive',
        contract: { id: 'c-inactive', code: 'SIR-001-00000', status: ContractStatus.INACTIVE },
        person: mockCreated,
        plan: mockPlan,
      };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockImplementation(async (opts) => {
          if (opts?.where?.contract?.status === ContractStatus.INACTIVE) {
            return [inactiveCp];
          }
          return [];
        }),
        create: jest.fn().mockImplementation((val) => ({ id: 'cp-new', ...val })),
        save: jest.fn().mockImplementation(async (val) => val),
        softRemove: jest.fn().mockResolvedValue(true),
      };
      const mockHistoryRepo = {
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return mockHistoryRepo;
        if (entity === HealthDeclaration) return { create: jest.fn(), save: jest.fn() };
        if (entity === ContractPersonExclusion) return { create: jest.fn(), save: jest.fn() };
        return {};
      });

      plansService.findOne.mockResolvedValue(mockPlan as unknown as Plan);
      personsService.findByIdentityCard.mockResolvedValue(null);
      personsService.create.mockResolvedValue(mockCreated);

      await service.addBeneficiary('contract-1', dto);

      expect(mockHistoryRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AffiliationAction.AFILIACION,
          reason: 'Proveniente del contrato SIR-001-00000',
        }),
      );
    });

    it('should assign provided affiliationDate to the new contract person', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue({ ...mockContract, affiliationDate: '2025-01-01' }),
        update: jest.fn().mockResolvedValue(true),
      };
      let capturedCp: Partial<ContractPerson>;
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((val) => {
          capturedCp = val;
          return { id: 'cp-new', ...val };
        }),
        save: jest.fn().mockImplementation(async (val) => val),
      };
      const mockHistoryRepo = {
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return mockHistoryRepo;
        return {};
      });

      plansService.findOne.mockResolvedValue(mockPlan as unknown as Plan);
      personsService.findByIdentityCard.mockResolvedValue(null);
      personsService.create.mockResolvedValue(mockCreated);

      await service.addBeneficiary('contract-1', {
        ...dto,
        affiliationDate: '2026-09-01',
      });

      expect(capturedCp.affiliationDate).toBe('2026-09-01');
    });

    it('should unset existing billing owners when adding a beneficiary with isBillingOwner = true', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      const mockPrevOwner = { id: 'cp-old', isBillingOwner: true } as unknown as ContractPerson;
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((val) => ({ id: 'cp-new', ...val })),
        save: jest.fn().mockImplementation(async (val) => val),
      };

      mockManager.find = jest.fn().mockResolvedValue([mockPrevOwner]);
      mockManager.save = jest.fn().mockResolvedValue(true);
      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return { create: jest.fn(), save: jest.fn() };
        if (entity === HealthDeclaration) return { create: jest.fn(), save: jest.fn() };
        if (entity === ContractPersonExclusion) return { create: jest.fn(), save: jest.fn() };
        return {};
      });

      plansService.findOne.mockResolvedValue(mockPlan as unknown as Plan);
      personsService.findByIdentityCard.mockResolvedValue(null);
      personsService.create.mockResolvedValue(mockCreated);

      await service.addBeneficiary('contract-1', { ...dto, isBillingOwner: true });

      expect(mockPrevOwner.isBillingOwner).toBe(false);
      expect(mockManager.save).toHaveBeenCalledWith(ContractPerson, mockPrevOwner);
      expect(mockManager.createQueryBuilder).toHaveBeenCalled();
    });

    it('should throw BadRequestException when attempting to add a TITULAR to a contract that already has one', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      const mockExistingTitular = {
        id: 'cp-titular',
        role: PersonRole.TITULAR,
      } as unknown as ContractPerson;
      const mockCpRepo = {
        findOne: jest.fn().mockImplementation(({ where }) => {
          if (where?.role === PersonRole.TITULAR) return Promise.resolve(mockExistingTitular);
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([]),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        return {};
      });

      personsService.findByIdentityCard.mockResolvedValue(null);
      personsService.create.mockResolvedValue(mockCreated);

      await expect(
        service.addBeneficiary('contract-1', { ...dto, role: PersonRole.TITULAR }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow adding an existing person as TITULAR without planId when contract has no titular', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      let capturedCp: Record<string, unknown> = {};
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((val) => {
          capturedCp = val;
          return { id: 'cp-titular-new', ...val };
        }),
        save: jest.fn().mockImplementation(async (val) => val),
      };
      const mockHistoryRepo = {
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return mockHistoryRepo;
        if (entity === HealthDeclaration) return { create: jest.fn(), save: jest.fn() };
        if (entity === ContractPersonExclusion) return { create: jest.fn(), save: jest.fn() };
        return {};
      });

      personsService.findByIdentityCard.mockResolvedValue(mockCreated);

      const res = await service.addBeneficiary('contract-1', {
        ...dto,
        planId: undefined,
        role: PersonRole.TITULAR,
        isBillingOwner: false,
      });

      expect(res).toEqual(mockCreated);
      expect(plansService.findOne).not.toHaveBeenCalled();
      expect(mockCpRepo.find).not.toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ role: PersonRole.AFILIADO }),
        }),
      );
      expect(mockCpRepo.find).not.toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ contract: { status: ContractStatus.INACTIVE } }),
        }),
      );
      expect(mockHistoryRepo.save).not.toHaveBeenCalled();
      expect(capturedCp.role).toBe(PersonRole.TITULAR);
      expect(capturedCp.plan).toBeNull();
      expect(capturedCp.isBillingOwner).toBe(false);
    });

    it('should replace existing TITULAR and inherit isBillingOwner when replaceTitular is true', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue(mockContract),
        update: jest.fn().mockResolvedValue(true),
      };
      const mockExistingTitular = {
        id: 'cp-old-titular',
        role: PersonRole.TITULAR,
        isBillingOwner: true,
      } as unknown as ContractPerson;
      let capturedCp: Record<string, unknown> = {};
      const mockCpRepo = {
        findOne: jest.fn().mockImplementation(({ where }) => {
          if (where?.role === PersonRole.TITULAR) return Promise.resolve(mockExistingTitular);
          return Promise.resolve(null);
        }),
        find: jest.fn().mockResolvedValue([]),
        softRemove: jest.fn().mockResolvedValue(true),
        create: jest.fn().mockImplementation((val) => {
          capturedCp = val;
          return { id: 'cp-titular-replacement', ...val };
        }),
        save: jest.fn().mockImplementation(async (val) => val),
      };

      mockManager.find = jest.fn().mockResolvedValue([]);
      mockManager.save = jest.fn().mockResolvedValue(true);
      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === AffiliationHistory) return { create: jest.fn(), save: jest.fn() };
        if (entity === HealthDeclaration) return { create: jest.fn(), save: jest.fn() };
        if (entity === ContractPersonExclusion) return { create: jest.fn(), save: jest.fn() };
        return {};
      });

      personsService.findByIdentityCard.mockResolvedValue(mockCreated);

      await service.addBeneficiary('contract-1', {
        ...dto,
        planId: undefined,
        role: PersonRole.TITULAR,
        isBillingOwner: false,
        replaceTitular: true,
      });

      expect(mockExistingTitular.isBillingOwner).toBe(false);
      expect(mockManager.save).toHaveBeenCalledWith(ContractPerson, mockExistingTitular);
      expect(mockCpRepo.softRemove).toHaveBeenCalledWith(mockExistingTitular);
      expect(capturedCp.role).toBe(PersonRole.TITULAR);
      expect(capturedCp.isBillingOwner).toBe(true);
      expect(capturedCp.plan).toBeNull();
    });
  });

  describe('removeAffiliate', () => {
    it('should throw NotFoundException if contractPerson not found', async () => {
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(service.removeAffiliate('invalid-id')).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if contractId does not match', async () => {
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        contract: { id: 'contract-1' },
      } as unknown as ContractPerson;
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockCp) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(service.removeAffiliate('cp-1', 'different-contract')).rejects.toThrow(
        'El afiliado no pertenece al contrato especificado.',
      );
    });

    it('should throw BadRequestException if trying to remove TITULAR', async () => {
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.TITULAR,
        isBillingOwner: false,
        contract: { id: 'contract-1' },
      } as unknown as ContractPerson;
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockCp) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(service.removeAffiliate('cp-1')).rejects.toThrow(
        'El TITULAR no puede ser eliminado',
      );
    });

    it('should throw BadRequestException if trying to remove billing owner', async () => {
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        isBillingOwner: true,
        contract: { id: 'contract-1' },
      } as unknown as ContractPerson;
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockCp) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(service.removeAffiliate('cp-1')).rejects.toThrow(
        'Debe existir un responsable de facturación',
      );
    });

    it('should remove affiliate and trigger invoice line removal and recalculation', async () => {
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        isBillingOwner: false,
        contract: { id: 'contract-1' },
        person: { id: 'p-1', name: 'Ana', plan: { amount: 30 } },
        plan: { amount: 30 },
      } as unknown as ContractPerson;

      const mockHistoryRepo = { create: jest.fn().mockImplementation((v) => v), save: jest.fn() };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockCp),
        softRemove: jest.fn().mockResolvedValue(true),
        find: jest.fn().mockResolvedValue([]),
      };
      const mockContractRepo = { update: jest.fn().mockResolvedValue(true) };

      mockManager.getRepository = jest.fn().mockImplementation((target) => {
        if (target === AffiliationHistory) return mockHistoryRepo;
        if (target === ContractPerson) return mockCpRepo;
        if (target === Contract) return mockContractRepo;
        return {};
      });

      await service.removeAffiliate('cp-1', 'contract-1');

      expect(mockHistoryRepo.save).toHaveBeenCalled();
      expect(mockCpRepo.softRemove).toHaveBeenCalledWith(mockCp);
      expect(invoiceService.removeAffiliateLineFromActiveInvoice).toHaveBeenCalledWith(
        'contract-1',
        'p-1',
        mockManager,
      );
    });
  });

  describe('setContractTitular', () => {
    it('should throw NotFoundException if contractPerson not found in contract', async () => {
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(
        service.setContractTitular('contract-1', { contractPersonId: 'cp-1' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should toggle titular in transaction and recalculate monthly amount', async () => {
      const mockTarget = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        contract: { id: 'contract-1' },
        person: { plan: { amount: 25 } },
      } as unknown as ContractPerson;

      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockTarget),
        find: jest.fn().mockResolvedValue([]),
      };
      const mockContractRepo = {
        update: jest.fn().mockResolvedValue(true),
      };

      mockManager.find = jest.fn().mockResolvedValue([]);
      mockManager.save = jest.fn().mockResolvedValue(true);
      mockManager.getRepository = jest.fn().mockImplementation((target) => {
        if (target === ContractPerson) return mockCpRepo;
        if (target === Contract) return mockContractRepo;
        return {};
      });

      await service.setContractTitular('contract-1', { contractPersonId: 'cp-1' });

      expect(mockManager.save).toHaveBeenCalled();
      expect(mockContractRepo.update).toHaveBeenCalled();
    });
  });

  describe('setBillingOwner', () => {
    it('should throw NotFoundException if target not found', async () => {
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(
        service.setBillingOwner('contract-1', { contractPersonId: 'cp-1' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should unset other billing owners and set target in transaction', async () => {
      const mockTarget = { id: 'cp-1', isBillingOwner: false } as unknown as ContractPerson;
      const mockPrev = { id: 'cp-prev', isBillingOwner: true } as unknown as ContractPerson;
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockTarget) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);
      mockManager.find = jest.fn().mockResolvedValue([mockPrev]);
      mockManager.save = jest.fn().mockResolvedValue(true);

      await service.setBillingOwner('contract-1', { contractPersonId: 'cp-1' });

      expect(mockPrev.isBillingOwner).toBe(false);
      expect(mockManager.save).toHaveBeenCalledWith(ContractPerson, mockPrev);
      expect(mockManager.createQueryBuilder).toHaveBeenCalled();
      expect(mockTarget.isBillingOwner).toBe(true);
      expect(mockManager.save).toHaveBeenCalledWith(ContractPerson, mockTarget);
    });
  });

  describe('recalculateMonthlyAmount', () => {
    it('should calculate sum of active AFILIADO plans and update contract', async () => {
      contractPersonsRepository.find.mockResolvedValue([
        {
          role: PersonRole.AFILIADO,
          plan: { amount: 20 },
          person: { status: PersonStatus.ACTIVE },
        } as unknown as ContractPerson,
        {
          role: PersonRole.AFILIADO,
          person: { status: PersonStatus.ACTIVE, plan: { amount: 30 } },
        } as unknown as ContractPerson,
        {
          role: PersonRole.TITULAR,
          plan: { amount: 50 },
          person: { status: PersonStatus.ACTIVE },
        } as unknown as ContractPerson,
      ]);

      await service.recalculateMonthlyAmount('contract-1');

      expect(contractsRepository.update).toHaveBeenCalledWith('contract-1', {
        monthlyAmount: 50,
      });
    });
  });

  describe('updateBeneficiary', () => {
    it('should throw NotFoundException if beneficiary not found', async () => {
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(
        service.updateBeneficiary('contract-1', 'cp-invalid', { name: 'Juan' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if planId provided for TITULAR', async () => {
      const mockCp = {
        id: 'cp-titular',
        role: PersonRole.TITULAR,
        contract: { id: 'contract-1' },
        person: { id: 'p-1', name: 'Pedro' },
      };
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockCp) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);

      await expect(
        service.updateBeneficiary('contract-1', 'cp-titular', { planId: 'plan-1' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if new plan does not exist', async () => {
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        contract: { id: 'contract-1' },
        person: { id: 'p-1', name: 'Pedro' },
      };
      const mockCpRepo = { findOne: jest.fn().mockResolvedValue(mockCp) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockCpRepo);
      plansService.findOne.mockResolvedValue(null);

      await expect(
        service.updateBeneficiary('contract-1', 'cp-1', { planId: 'plan-nonexistent' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should update person, relationship, and plan, triggering invoice line update and monthly amount recalculation', async () => {
      const mockOldPlan = { id: 'plan-old', name: 'Plan Basico', amount: 10 };
      const mockNewPlan = { id: 'plan-new', name: 'Plan Premium', amount: 25 };
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        contract: { id: 'contract-1' },
        person: { id: 'p-1', name: 'Pedro', plan: mockOldPlan },
        plan: mockOldPlan,
        relationship: undefined,
        affiliationDate: undefined as unknown as Date,
      };

      const mockPersonRepo = { update: jest.fn().mockResolvedValue(true) };
      const mockContractRepo = { update: jest.fn().mockResolvedValue(true) };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockCp),
        save: jest.fn().mockImplementation(async (cp) => cp),
        find: jest.fn().mockResolvedValue([
          {
            role: PersonRole.AFILIADO,
            plan: mockNewPlan,
            person: { status: PersonStatus.ACTIVE },
          },
        ]),
      };
      const mockHdRepo = {
        delete: jest.fn().mockResolvedValue(true),
        create: jest.fn().mockImplementation((val) => val),
        save: jest.fn().mockResolvedValue(true),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === Person) return mockPersonRepo;
        if (entity === Contract) return mockContractRepo;
        if (entity === HealthDeclaration) return mockHdRepo;
        return {};
      });

      plansService.findOne.mockResolvedValue(mockNewPlan as unknown as Plan);
      personsService.update.mockResolvedValue({
        id: 'p-1',
        name: 'Pedro Actualizado',
      } as unknown as Person);

      const result = await service.updateBeneficiary('contract-1', 'cp-1', {
        name: 'Pedro Actualizado',
        relationship: Parentesco.HIJO,
        planId: 'plan-new',
        affiliationDate: '2026-09-05',
      });

      expect(personsService.update).toHaveBeenCalledWith(
        'p-1',
        expect.objectContaining({ name: 'Pedro Actualizado' }),
        mockManager,
      );
      expect(mockCp.relationship).toBe('HIJO');
      expect(mockCp.affiliationDate).toBe('2026-09-05');
      expect(mockCp.plan).toEqual(mockNewPlan);
      expect(mockPersonRepo.update).toHaveBeenCalledWith('p-1', { plan: mockNewPlan });
      expect(invoiceService.updatePlanLineOnActiveInvoice).toHaveBeenCalledWith(
        'contract-1',
        'p-1',
        'plan-new',
        25,
        'Plan Premium',
        mockManager,
      );
      expect(mockContractRepo.update).toHaveBeenCalledWith('contract-1', { monthlyAmount: 25 });
      expect(result).toBeDefined();
    });
  });

  describe('bulkUpdateBeneficiaries', () => {
    it('should throw NotFoundException if contract not found', async () => {
      const mockContractRepo = { findOne: jest.fn().mockResolvedValue(null) };
      mockManager.getRepository = jest.fn().mockReturnValue(mockContractRepo);

      await expect(
        service.bulkUpdateBeneficiaries('contract-invalid', {
          beneficiaries: [{ contractPersonId: 'cp-1', name: 'Pedro' }],
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should update multiple beneficiaries and recalculate monthly amount once', async () => {
      const mockContractRepo = {
        findOne: jest.fn().mockResolvedValue({ id: 'contract-1' }),
        update: jest.fn().mockResolvedValue(true),
      };
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        contract: { id: 'contract-1' },
        person: { id: 'p-1', name: 'Pedro' },
        plan: null,
      };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockCp),
        save: jest.fn().mockImplementation(async (cp) => cp),
        find: jest.fn().mockResolvedValue([]),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        return {};
      });

      const updateSpy = jest
        .spyOn(service, 'updateBeneficiary')
        .mockResolvedValue(mockCp as unknown as ContractPerson);

      const result = await service.bulkUpdateBeneficiaries('contract-1', {
        beneficiaries: [
          { contractPersonId: 'cp-1', name: 'Pedro' },
          { id: 'cp-2', name: 'Maria' },
        ],
      });

      expect(updateSpy).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(2);
      expect(mockContractRepo.update).toHaveBeenCalled();
    });

    it('should throw BadRequestException if an item lacks both contractPersonId and id', async () => {
      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) {
          return {
            findOne: jest.fn().mockResolvedValue({ id: 'contract-1' }),
          };
        }
        return {};
      });

      await expect(
        service.bulkUpdateBeneficiaries('contract-1', {
          beneficiaries: [{ name: 'Pedro' } as unknown as BulkUpdateBeneficiaryItemDto],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateBeneficiary - Health Exclusions integration', () => {
    it('should replace exclusions when dto.exclusions is provided', async () => {
      const mockContract = { id: 'contract-1' };
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        plan: { id: 'plan-1' },
        contract: mockContract,
        person: { id: 'p-1' },
      };
      const mockContractRepo = { findOne: jest.fn().mockResolvedValue(mockContract) };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockCp),
        save: jest.fn().mockResolvedValue(mockCp),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        return {};
      });

      const dto: UpdateBeneficiaryDto = {
        exclusions: [{ medicalServiceId: 'ms-1', reason: 'Excluido' }],
      };

      await service.updateBeneficiary('contract-1', 'cp-1', dto);

      expect(healthExclusionsService.replaceExclusions).toHaveBeenCalledWith(
        mockCp,
        dto.exclusions,
        mockManager,
      );
    });

    it('should resync automatic exclusions when dto.exclusions is undefined and dto.healthDeclarations is provided', async () => {
      const mockContract = { id: 'contract-1' };
      const mockCp = {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        plan: { id: 'plan-1' },
        contract: mockContract,
        person: { id: 'p-1' },
      };
      const mockContractRepo = { findOne: jest.fn().mockResolvedValue(mockContract) };
      const mockCpRepo = {
        findOne: jest.fn().mockResolvedValue(mockCp),
        save: jest.fn().mockResolvedValue(mockCp),
      };
      const mockHdRepo = {
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
        save: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((x) => x),
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Contract) return mockContractRepo;
        if (entity === ContractPerson) return mockCpRepo;
        if (entity === HealthDeclaration) return mockHdRepo;
        return {};
      });

      const dto: UpdateBeneficiaryDto = {
        healthDeclarations: [{ category: HealthCategory.CARDIOVASCULAR, hasCondition: true }],
      };

      await service.updateBeneficiary('contract-1', 'cp-1', dto);

      expect(healthExclusionsService.resyncAutomaticExclusions).toHaveBeenCalledWith(
        mockCp,
        dto.healthDeclarations,
        mockManager,
      );
    });
  });

  describe('CreateBeneficiaryDto validation', () => {
    it('should allow omitting planId when role is TITULAR and accept replaceTitular', async () => {
      const instance = plainToInstance(CreateBeneficiaryDto, {
        name: 'Ana Perez',
        typeIdentityCard: TypeIdentityCard.V,
        identityCard: '11223344',
        role: PersonRole.TITULAR,
        isBillingOwner: true,
        replaceTitular: true,
      });

      const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
      expect(errors).toHaveLength(0);
    });

    it('should fail validation when role is AFILIADO and planId is omitted', async () => {
      const instance = plainToInstance(CreateBeneficiaryDto, {
        name: 'Ana Perez',
        typeIdentityCard: TypeIdentityCard.V,
        identityCard: '11223344',
        role: PersonRole.AFILIADO,
        isBillingOwner: false,
      });

      const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
      expect(errors.some((e) => e.property === 'planId')).toBe(true);
    });
  });
});
