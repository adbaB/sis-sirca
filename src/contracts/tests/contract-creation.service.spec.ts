import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Advisor } from '../../advisors/entities/advisor.entity';
import { InvoiceService } from '../../billing/invoices/services/invoice.service';
import { SystemCounter } from '../../common/entities/system-counter.entity';
import { Person, TypeIdentityCard } from '../../persons/entities/person.entity';
import { PlansService } from '../../plans/services/plans.service';
import { CreateContractFullDto } from '../dto/create-contract-full.dto';
import { AffiliationHistory } from '../entities/affiliation-history.entity';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { ContractType } from '../enums/contract-type.enum';
import { HealthDeclaration } from '../entities/health-declaration.entity';
import { ContractPersonExclusion } from '../entities/contract-person-exclusion.entity';
import { ContractAffiliationService } from '../services/contract-affiliation.service';
import { ContractCreationService } from '../services/contract-creation.service';
import { ContractPdfService } from '../services/contract-pdf.service';
import { HealthExclusionsService } from '../services/health-exclusions.service';

describe('ContractCreationService', () => {
  let service: ContractCreationService;
  let invoiceService: jest.Mocked<InvoiceService>;
  let affiliationService: jest.Mocked<ContractAffiliationService>;
  let contractPdfService: jest.Mocked<ContractPdfService>;
  let healthExclusionsService: jest.Mocked<HealthExclusionsService>;
  let mockManager: Record<string, unknown>;
  let mockQr: Record<string, unknown>;

  const mockAdvisor = { id: 'adv-1', code: '001', name: 'Asesor Test' } as Advisor;
  const mockContract: Contract = {
    id: 'contract-1',
    code: 'SIR-001-00001',
    status: ContractStatus.ACTIVE,
    contractType: ContractType.INDIVIDUAL,
    monthlyAmount: 50,
    retentionPercentage: 0,
    advisorCommission: 0,
    excludeFromNextBilling: false,
    isInternalStaff: false,
    affiliationDate: new Date('2026-08-01'),
    cutoffDay: 5,
    inactivationReason: null as unknown as string,
    contractPersons: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null as unknown as Date,
  };

  beforeEach(async () => {
    mockManager = {
      getRepository: jest.fn(),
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
        ContractCreationService,
        {
          provide: getRepositoryToken(Contract),
          useValue: {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(mockContract),
          },
        },
        {
          provide: DataSource,
          useValue: {
            createQueryRunner: jest.fn().mockReturnValue(mockQr),
          },
        },
        {
          provide: InvoiceService,
          useValue: {
            generateInvoiceForContract: jest.fn().mockResolvedValue({}),
          },
        },
        {
          provide: PlansService,
          useValue: {
            findOne: jest.fn().mockResolvedValue({ id: 'plan-1', name: 'Plan Básico', amount: 50 }),
          },
        },
        {
          provide: ContractAffiliationService,
          useValue: {
            recalculateMonthlyAmount: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ContractPdfService,
          useValue: {
            generateAndUploadContractPdf: jest.fn().mockResolvedValue('https://s3/contract.pdf'),
          },
        },
        {
          provide: HealthExclusionsService,
          useValue: {
            detectAndPersistExclusions: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    service = module.get<ContractCreationService>(ContractCreationService);
    invoiceService = module.get(InvoiceService);
    affiliationService = module.get(ContractAffiliationService);
    contractPdfService = module.get(ContractPdfService);
    healthExclusionsService = module.get(HealthExclusionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createFull', () => {
    it('should reject if more than one TITULAR is provided', async () => {
      const dto: CreateContractFullDto = {
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '1',
            name: 'Juan',
            role: PersonRole.TITULAR,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '2',
            name: 'Pedro',
            role: PersonRole.TITULAR,
          },
        ],
      };

      await expect(service.createFull(dto)).rejects.toThrow(BadRequestException);
    });

    it('should reject if AFILIADO has no planId', async () => {
      const dto: CreateContractFullDto = {
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '1',
            name: 'Juan',
            role: PersonRole.AFILIADO,
          },
        ],
      };

      await expect(service.createFull(dto)).rejects.toThrow(BadRequestException);
    });

    it('should reject if affiliates contain duplicate identity cards', async () => {
      const dto: CreateContractFullDto = {
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Juan',
            role: PersonRole.TITULAR,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Juan Duplicado',
            role: PersonRole.AFILIADO,
            planId: 'plan-1',
          },
        ],
      };

      await expect(service.createFull(dto)).rejects.toThrow(
        'La persona con cédula V-12345678 está duplicada en la lista de afiliados.',
      );
    });

    it('should create contract and affiliates full transactionally and trigger post-commit tasks', async () => {
      const dto: CreateContractFullDto = {
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Carlos Titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '87654321',
            name: 'Maria Beneficiaria',
            role: PersonRole.AFILIADO,
            planId: 'plan-1',
            birthDate: '1995-05-15',
            weight: 65,
            height: 1.65,
          },
        ],
      };

      const mockCounter = { key: 'contract_code', value: 1 };
      const mockSavedPerson1 = {
        id: 'p-1',
        identityCard: '12345678',
        typeIdentityCard: 'V',
        name: 'Carlos Titular',
      };
      const mockSavedPerson2 = {
        id: 'p-2',
        identityCard: '87654321',
        typeIdentityCard: 'V',
        name: 'Maria Beneficiaria',
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Advisor) {
          return { findOne: jest.fn().mockResolvedValue(mockAdvisor) };
        }
        if (entity === SystemCounter) {
          return {
            findOne: jest.fn().mockResolvedValue(mockCounter),
            save: jest.fn().mockResolvedValue(mockCounter),
          };
        }
        if (entity === Contract) {
          return {
            create: jest.fn().mockReturnValue(mockContract),
            save: jest.fn().mockResolvedValue(mockContract),
            findOne: jest.fn().mockResolvedValue(mockContract),
          };
        }
        if (entity === Person) {
          return {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (p) => {
              if (p.identityCard === '12345678') return mockSavedPerson1;
              return mockSavedPerson2;
            }),
          };
        }
        if (entity === ContractPerson) {
          return {
            find: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (val) => ({ id: 'cp-saved', ...val })),
          };
        }
        if (entity === AffiliationHistory) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(true),
          };
        }
        if (entity === HealthDeclaration) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue([]),
          };
        }
        if (entity === ContractPersonExclusion) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue([]),
          };
        }
        return {};
      });

      const res = await service.createFull(dto);

      expect(res).toEqual(mockContract);
      expect(healthExclusionsService.detectAndPersistExclusions).toHaveBeenCalled();
      expect(affiliationService.recalculateMonthlyAmount).toHaveBeenCalledWith(
        mockContract.id,
        mockManager,
      );

      expect(invoiceService.generateInvoiceForContract).toHaveBeenCalledWith(
        mockContract.id,
        undefined,
        true,
      );
      expect(contractPdfService.generateAndUploadContractPdf).toHaveBeenCalledWith(mockContract.id);
    });

    it('should pass cutoffDay from the DTO to the created contract', async () => {
      const createSpy = jest.fn().mockReturnValue(mockContract);
      const mockCounter = { key: 'contract_code', value: 1 };
      const mockSavedPerson = {
        id: 'p-1',
        identityCard: '12345678',
        typeIdentityCard: 'V',
        name: 'Carlos Titular',
      };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Advisor) {
          return { findOne: jest.fn().mockResolvedValue(mockAdvisor) };
        }
        if (entity === SystemCounter) {
          return {
            findOne: jest.fn().mockResolvedValue(mockCounter),
            save: jest.fn().mockResolvedValue(mockCounter),
          };
        }
        if (entity === Contract) {
          return {
            create: createSpy,
            save: jest.fn().mockResolvedValue(mockContract),
            findOne: jest.fn().mockResolvedValue(mockContract),
          };
        }
        if (entity === Person) {
          return {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(mockSavedPerson),
          };
        }
        if (entity === ContractPerson) {
          return {
            find: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (val) => ({ id: 'cp-saved', ...val })),
          };
        }
        if (entity === AffiliationHistory) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(true),
          };
        }
        if (entity === HealthDeclaration) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue([]),
          };
        }
        return {};
      });

      await service.createFull({
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        cutoffDay: 15,
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Carlos Titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
          },
        ],
      });

      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ cutoffDay: 15 }));
    });

    it('should assign contract affiliationDate or affiliate specific affiliationDate to contract persons', async () => {
      const mockCounter = { key: 'contract_code', value: 1 };
      const mockSavedPerson1 = {
        id: 'p-1',
        identityCard: '12345678',
        typeIdentityCard: 'V',
        name: 'Carlos Titular',
      };
      const mockSavedPerson2 = {
        id: 'p-2',
        identityCard: '87654321',
        typeIdentityCard: 'V',
        name: 'Maria Beneficiaria',
      };

      const createdContractPersons: Partial<ContractPerson>[] = [];
      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Advisor) return { findOne: jest.fn().mockResolvedValue(mockAdvisor) };
        if (entity === SystemCounter) {
          return {
            findOne: jest.fn().mockResolvedValue(mockCounter),
            save: jest.fn().mockResolvedValue(mockCounter),
          };
        }
        if (entity === Contract) {
          return {
            create: jest.fn().mockReturnValue(mockContract),
            save: jest.fn().mockResolvedValue(mockContract),
            findOne: jest.fn().mockResolvedValue(mockContract),
          };
        }
        if (entity === Person) {
          return {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (p) => {
              if (p.identityCard === '12345678') return mockSavedPerson1;
              return mockSavedPerson2;
            }),
          };
        }
        if (entity === ContractPerson) {
          return {
            find: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockImplementation((val) => {
              createdContractPersons.push(val);
              return val;
            }),
            save: jest.fn().mockImplementation(async (val) => ({ id: 'cp-saved', ...val })),
          };
        }
        if (entity === AffiliationHistory) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(true),
          };
        }
        if (entity === HealthDeclaration) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue([]),
          };
        }
        return {};
      });

      await service.createFull({
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Carlos Titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '87654321',
            name: 'Maria Beneficiaria',
            role: PersonRole.AFILIADO,
            planId: 'plan-1',
            affiliationDate: '2026-08-15',
            birthDate: '1995-05-15',
            weight: 65,
            height: 1.65,
          },
        ],
      });

      expect(createdContractPersons).toHaveLength(2);
      expect(createdContractPersons[0].affiliationDate).toBe(mockContract.affiliationDate);
      expect(createdContractPersons[1].affiliationDate).toBe('2026-08-15');
    });

    it('should force financial defaults to 0 and skip initial invoice for internal staff contracts', async () => {
      const staffContract = {
        ...mockContract,
        id: 'contract-staff-1',
        code: 'SIR-001-00099',
        isInternalStaff: true,
        advisorCommission: 0,
        retentionPercentage: 0,
        monthlyAmount: 0,
      };
      const createSpy = jest.fn().mockReturnValue(staffContract);
      const mockCounter = { key: 'contract_code', value: 98 };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Advisor) return { findOne: jest.fn().mockResolvedValue(mockAdvisor) };
        if (entity === SystemCounter) {
          return {
            findOne: jest.fn().mockResolvedValue(mockCounter),
            save: jest.fn().mockResolvedValue(mockCounter),
          };
        }
        if (entity === Contract) {
          return {
            create: createSpy,
            save: jest.fn().mockResolvedValue(staffContract),
            findOne: jest.fn().mockResolvedValue(staffContract),
          };
        }
        if (entity === Person) {
          return {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue({ id: 'p-staff', name: 'Ana SIRCA' }),
          };
        }
        if (entity === ContractPerson) {
          return {
            find: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (val) => ({ id: 'cp-staff', ...val })),
          };
        }
        if (entity === AffiliationHistory) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(true),
          };
        }
        if (entity === HealthDeclaration) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue([]),
          };
        }
        return {};
      });

      const res = await service.createFull({
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        isInternalStaff: true,
        advisorCommission: 50,
        retentionPercentage: 10,
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '12345678',
            name: 'Ana SIRCA',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '87654321',
            name: 'Ana SIRCA',
            role: PersonRole.AFILIADO,
            planId: 'plan-1',
            birthDate: '1992-03-10',
            weight: 70,
            height: 1.7,
          },
        ],
      });

      expect(res.isInternalStaff).toBe(true);
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          isInternalStaff: true,
          advisorCommission: 0,
          retentionPercentage: 0,
          monthlyAmount: 0,
        }),
      );
      expect(invoiceService.generateInvoiceForContract).not.toHaveBeenCalled();
      expect(contractPdfService.generateAndUploadContractPdf).toHaveBeenCalledWith(
        staffContract.id,
      );
    });

    it('should infer CORPORATE contractType for J/G titular, force isBillingOwner=true, and skip HealthDeclaration & exclusions on corporate titular', async () => {
      const corpContract = {
        ...mockContract,
        id: 'contract-corp-1',
        code: 'SIR-001-00100',
        contractType: ContractType.CORPORATE,
      };
      const createSpy = jest.fn().mockReturnValue(corpContract);
      const cpCreateSpy = jest.fn().mockImplementation((val) => val);
      const hdSaveSpy = jest.fn().mockResolvedValue([]);
      const mockCounter = { key: 'contract_code', value: 99 };

      mockManager.getRepository = jest.fn().mockImplementation((entity) => {
        if (entity === Advisor) return { findOne: jest.fn().mockResolvedValue(mockAdvisor) };
        if (entity === SystemCounter) {
          return {
            findOne: jest.fn().mockResolvedValue(mockCounter),
            save: jest.fn().mockResolvedValue(mockCounter),
          };
        }
        if (entity === Contract) {
          return {
            create: createSpy,
            save: jest.fn().mockResolvedValue(corpContract),
            findOne: jest.fn().mockResolvedValue(corpContract),
          };
        }
        if (entity === Person) {
          return {
            findOne: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockImplementation(async (p) => ({ id: `p-${p.identityCard}`, ...p })),
          };
        }
        if (entity === ContractPerson) {
          return {
            find: jest.fn().mockResolvedValue([]),
            create: cpCreateSpy,
            save: jest.fn().mockImplementation(async (val) => ({ id: `cp-${val.role}`, ...val })),
          };
        }
        if (entity === AffiliationHistory) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: jest.fn().mockResolvedValue(true),
          };
        }
        if (entity === HealthDeclaration) {
          return {
            create: jest.fn().mockImplementation((val) => val),
            save: hdSaveSpy,
          };
        }
        return {};
      });

      await service.createFull({
        affiliationDate: '2026-08-01',
        advisorId: 'adv-1',
        affiliates: [
          {
            typeIdentityCard: TypeIdentityCard.J,
            identityCard: '301234567',
            name: 'Empresa Salud C.A.',
            role: PersonRole.TITULAR,
            legalRepresentative: 'María González',
            isBillingOwner: false,
          },
          {
            typeIdentityCard: TypeIdentityCard.V,
            identityCard: '18111222',
            name: 'Empleado Uno',
            role: PersonRole.AFILIADO,
            planId: 'plan-1',
            birthDate: '1990-02-10',
            weight: 72,
            height: 1.74,
          },
        ],
      });

      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ contractType: ContractType.CORPORATE }),
      );
      expect(cpCreateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ role: PersonRole.TITULAR, isBillingOwner: true }),
      );
      expect(hdSaveSpy).not.toHaveBeenCalled();
      expect(healthExclusionsService.detectAndPersistExclusions).toHaveBeenCalledTimes(1);
    });

    it('should reject when contractType is explicitly INDIVIDUAL for a J/G titular', async () => {
      await expect(
        service.createFull({
          affiliationDate: '2026-08-01',
          advisorId: 'adv-1',
          contractType: ContractType.INDIVIDUAL,
          affiliates: [
            {
              typeIdentityCard: TypeIdentityCard.J,
              identityCard: '301234567',
              name: 'Empresa Salud C.A.',
              role: PersonRole.TITULAR,
              legalRepresentative: 'María González',
            },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
