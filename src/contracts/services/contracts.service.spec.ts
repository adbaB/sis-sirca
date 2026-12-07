import { Test, TestingModule } from '@nestjs/testing';
import { ContractAffiliationService } from './contract-affiliation.service';
import { ContractVerificationService } from './contract-verification.service';
import { ContractCreationService } from './contract-creation.service';
import { ContractLifecycleService } from './contract-lifecycle.service';
import { ContractReactivationService } from './contract-reactivation.service';
import { ContractPdfService } from './contract-pdf.service';
import { ContractStatisticsService } from './contract-statistics.service';
import { ContractsService } from './contracts.service';
import { ContractSuspensionService } from './contract-suspension.service';
import { HealthExclusionsService } from './health-exclusions.service';
import { ContractAttachmentService } from './contract-attachment.service';
import { ContractQueryRepository } from '../repositories/contract-query.repository';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { CreateContractFullDto } from '../dto/create-contract-full.dto';
import { FindContractDto } from '../dto/find-contract.dto';
import { UpdateContractDto } from '../dto/update-contract.dto';
import { InactivateContractDto } from '../dto/inactivate-contract.dto';
import { ActivateContractDto } from '../dto/activate-contract.dto';
import { CreateBeneficiaryDto } from '../dto/create-beneficiary.dto';
import { UpdateBeneficiaryDto } from '../dto/update-beneficiary.dto';
import { BulkUpdateBeneficiariesDto } from '../dto/bulk-update-beneficiaries.dto';
import { SetContractTitularDto } from '../dto/set-contract-titular.dto';
import { SetBillingOwnerDto } from '../dto/set-billing-owner.dto';
import { EntityManager } from 'typeorm';
import { Person, TypeIdentityCard } from '../../persons/entities/person.entity';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import type { JwtPayload } from '../../auth/guards/auth.guard';

describe('ContractsService (Facade)', () => {
  let service: ContractsService;
  let creationService: jest.Mocked<ContractCreationService>;
  let lifecycleService: jest.Mocked<ContractLifecycleService>;
  let affiliationService: jest.Mocked<ContractAffiliationService>;
  let verificationService: jest.Mocked<ContractVerificationService>;
  let reactivationService: jest.Mocked<ContractReactivationService>;
  let pdfService: jest.Mocked<ContractPdfService>;
  let statisticsService: jest.Mocked<ContractStatisticsService>;
  let queryRepository: jest.Mocked<ContractQueryRepository>;
  let healthExclusionsService: jest.Mocked<HealthExclusionsService>;
  let attachmentService: jest.Mocked<ContractAttachmentService>;
  let suspensionService: jest.Mocked<ContractSuspensionService>;

  const mockContract = {
    id: 'contract-uuid-1',
    code: 'SIR-001-00001',
    status: ContractStatus.ACTIVE,
    monthlyAmount: 50,
  } as Contract;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractsService,
        {
          provide: ContractCreationService,
          useValue: {
            createFull: jest.fn().mockResolvedValue(mockContract),
          },
        },
        {
          provide: ContractReactivationService,
          useValue: {
            syncReactivationEligibility: jest.fn().mockResolvedValue(new Date('2026-09-08')),
          },
        },
        {
          provide: ContractLifecycleService,
          useValue: {
            findOne: jest.fn().mockResolvedValue(mockContract),
            findByCode: jest.fn().mockResolvedValue(mockContract),
            update: jest.fn().mockResolvedValue(mockContract),
            remove: jest.fn().mockResolvedValue(undefined),
            inactivate: jest.fn().mockResolvedValue(mockContract),
            renew: jest.fn().mockResolvedValue(mockContract),
            activate: jest.fn().mockResolvedValue(mockContract),
            syncReactivationEligibility: jest.fn().mockResolvedValue(new Date('2026-09-08')),
            setAdvisor: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ContractAffiliationService,
          useValue: {
            addBeneficiary: jest.fn().mockResolvedValue({ id: 'person-1' } as Person),
            updateBeneficiary: jest
              .fn()
              .mockResolvedValue({ id: 'cp-1' } as unknown as ContractPerson),
            bulkUpdateBeneficiaries: jest
              .fn()
              .mockResolvedValue([{ id: 'cp-1' }] as unknown as ContractPerson[]),
            removeAffiliate: jest.fn().mockResolvedValue(undefined),
            setContractTitular: jest.fn().mockResolvedValue(undefined),
            setBillingOwner: jest.fn().mockResolvedValue(undefined),
            recalculateMonthlyAmount: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ContractVerificationService,
          useValue: {
            verifyPersonAffiliation: jest
              .fn()
              .mockResolvedValue({ exists: true, person: null, activeContracts: [] }),
            verifyContractByCode: jest.fn().mockResolvedValue({ exists: true, contract: null }),
            verifyUnified: jest.fn().mockResolvedValue({ type: 'contract', contract: null }),
          },
        },
        {
          provide: ContractPdfService,
          useValue: {
            generateContractPdfBuffer: jest.fn().mockResolvedValue(Buffer.from('pdf')),
            generateAndUploadContractPdf: jest.fn().mockResolvedValue('https://s3/pdf.pdf'),
          },
        },
        {
          provide: ContractStatisticsService,
          useValue: {
            getPipelineStats: jest.fn().mockResolvedValue({
              stats: { totalPipeline: 100, totalCollected: 50, totalPending: 50 },
              counts: { pending: 1, rejected: 0, partial: 0, paid: 0 },
            }),
            getAffiliationStats: jest.fn().mockResolvedValue({
              mode: 'billing',
              period: { startDate: '2026-07-25', endDate: '2026-08-24' },
              newAffiliations: 5,
              disaffiliations: 1,
              revenueGained: 100,
              revenueLost: 20,
              netChange: 4,
              netRevenueChange: 80,
            }),
          },
        },
        {
          provide: ContractQueryRepository,
          useValue: {
            findAllPaginated: jest.fn().mockResolvedValue({
              data: [mockContract],
              meta: {
                totalItems: 1,
                itemCount: 1,
                itemsPerPage: 10,
                totalPages: 1,
                currentPage: 1,
              },
            }),
            findRenewalsPaginated: jest.fn().mockResolvedValue({
              data: [mockContract],
              counts: { expiringSoon: 1, pendingRenewal: 0 },
              meta: {
                totalItems: 1,
                itemCount: 1,
                itemsPerPage: 10,
                totalPages: 1,
                currentPage: 1,
              },
            }),
          },
        },
        {
          provide: HealthExclusionsService,
          useValue: {
            evaluateHealthExclusions: jest.fn(),
          },
        },
        {
          provide: ContractAttachmentService,
          useValue: {
            uploadAttachment: jest.fn().mockResolvedValue({ url: 'https://s3/doc.pdf' }),
            addAttachment: jest.fn().mockResolvedValue({
              url: 'https://s3/doc.pdf',
              attachments: ['https://s3/doc.pdf'],
            }),
          },
        },
        {
          provide: ContractSuspensionService,
          useValue: {
            suspendManual: jest.fn().mockResolvedValue(mockContract),
          },
        },
      ],
    }).compile();

    service = module.get<ContractsService>(ContractsService);
    creationService = module.get(ContractCreationService);
    lifecycleService = module.get(ContractLifecycleService);
    affiliationService = module.get(ContractAffiliationService);
    verificationService = module.get(ContractVerificationService);
    reactivationService = module.get(ContractReactivationService);
    pdfService = module.get(ContractPdfService);
    statisticsService = module.get(ContractStatisticsService);
    queryRepository = module.get(ContractQueryRepository);
    healthExclusionsService = module.get(HealthExclusionsService);
    attachmentService = module.get(ContractAttachmentService);
    suspensionService = module.get(ContractSuspensionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Creation delegates', () => {
    it('createFull should delegate to creationService.createFull', async () => {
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
        ],
      };
      const res = await service.createFull(dto);
      expect(creationService.createFull).toHaveBeenCalledWith(dto);
      expect(res).toEqual(mockContract);
    });
  });

  describe('Queries & Search delegates', () => {
    it('findAll should delegate to queryRepository.findAllPaginated', async () => {
      const query: FindContractDto = { search: 'SIR' };
      const res = await service.findAll(query);
      expect(queryRepository.findAllPaginated).toHaveBeenCalledWith(query);
      expect(res.data).toEqual([mockContract]);
    });

    it('findRenewals should delegate to queryRepository.findRenewalsPaginated', async () => {
      const query = { search: 'SIR' };
      const res = await service.findRenewals(query, 'advisor-1');
      expect(queryRepository.findRenewalsPaginated).toHaveBeenCalledWith(query, 'advisor-1');
      expect(res.data).toEqual([mockContract]);
      expect(res.counts.expiringSoon).toBe(1);
    });

    it('findOne should delegate to lifecycleService.findOne', async () => {
      const res = await service.findOne('contract-uuid-1');
      expect(lifecycleService.findOne).toHaveBeenCalledWith('contract-uuid-1');
      expect(res).toEqual(mockContract);
    });

    it('findByCode should delegate to lifecycleService.findByCode', async () => {
      const res = await service.findByCode('SIR-001-00001');
      expect(lifecycleService.findByCode).toHaveBeenCalledWith('SIR-001-00001');
      expect(res).toEqual(mockContract);
    });
  });

  describe('Lifecycle delegates', () => {
    it('update should delegate to lifecycleService.update', async () => {
      const dto: UpdateContractDto = { retentionPercentage: 10 };
      const res = await service.update('contract-uuid-1', dto);
      expect(lifecycleService.update).toHaveBeenCalledWith('contract-uuid-1', dto);
      expect(res).toEqual(mockContract);
    });

    it('remove should delegate to lifecycleService.remove', async () => {
      await service.remove('contract-uuid-1');
      expect(lifecycleService.remove).toHaveBeenCalledWith('contract-uuid-1');
    });

    it('inactivate should delegate to lifecycleService.inactivate', async () => {
      const dto: InactivateContractDto = { reason: 'Mora' };
      const res = await service.inactivate('contract-uuid-1', dto);
      expect(lifecycleService.inactivate).toHaveBeenCalledWith('contract-uuid-1', dto);
      expect(res).toEqual(mockContract);
    });

    it('suspend should delegate to suspensionService.suspendManual', async () => {
      const res = await service.suspend('contract-uuid-1', { reason: 'Mora manual' });
      expect(suspensionService.suspendManual).toHaveBeenCalledWith(
        'contract-uuid-1',
        'Mora manual',
      );
      expect(res).toEqual(mockContract);
    });

    it('renew should delegate to lifecycleService.renew', async () => {
      const dto = { startDate: '2026-09-01', expirationDate: '2027-09-01' };
      const res = await service.renew('contract-uuid-1', dto);
      expect(lifecycleService.renew).toHaveBeenCalledWith('contract-uuid-1', dto);
      expect(res).toEqual(mockContract);
    });

    it('activate should delegate to lifecycleService.activate', async () => {
      const res = await service.activate('contract-uuid-1');
      expect(lifecycleService.activate).toHaveBeenCalledWith(
        'contract-uuid-1',
        undefined,
        undefined,
      );
      expect(res).toEqual(mockContract);
    });

    it('activate should delegate with dto and user when provided', async () => {
      const dto: ActivateContractDto = { reason: 'Excepción autorizada' };
      const user: JwtPayload = { roleId: 'role-1', userId: 'user-1' };
      const res = await service.activate('contract-uuid-1', dto, user);
      expect(lifecycleService.activate).toHaveBeenCalledWith('contract-uuid-1', dto, user);
      expect(res).toEqual(mockContract);
    });

    it('syncReactivationEligibility should delegate to reactivationService.syncReactivationEligibility', async () => {
      const manager = {} as unknown as EntityManager;
      const res = await service.syncReactivationEligibility('contract-uuid-1', manager);
      expect(reactivationService.syncReactivationEligibility).toHaveBeenCalledWith(
        'contract-uuid-1',
        manager,
      );
      expect(res).toEqual(new Date('2026-09-08'));
    });

    it('setAdvisor should delegate to lifecycleService.setAdvisor', async () => {
      await service.setAdvisor('contract-uuid-1', 'adv-2');
      expect(lifecycleService.setAdvisor).toHaveBeenCalledWith('contract-uuid-1', 'adv-2');
    });
  });

  describe('Affiliation delegates', () => {
    it('addBeneficiary should delegate to affiliationService.addBeneficiary', async () => {
      const dto: CreateBeneficiaryDto = {
        name: 'Maria',
        typeIdentityCard: TypeIdentityCard.V,
        identityCard: '87654321',
        planId: 'plan-1',
        role: PersonRole.AFILIADO,
        isBillingOwner: false,
        contractId: 'contract-uuid-1',
      };
      const res = await service.addBeneficiary('contract-uuid-1', dto);
      expect(affiliationService.addBeneficiary).toHaveBeenCalledWith('contract-uuid-1', dto);
      expect(res.id).toBe('person-1');
    });

    it('updateBeneficiary should delegate to affiliationService.updateBeneficiary', async () => {
      const dto: UpdateBeneficiaryDto = { name: 'Maria Actualizada' };
      const res = await service.updateBeneficiary('contract-uuid-1', 'cp-1', dto);
      expect(affiliationService.updateBeneficiary).toHaveBeenCalledWith(
        'contract-uuid-1',
        'cp-1',
        dto,
      );
      expect(res).toEqual({ id: 'cp-1' });
    });

    it('bulkUpdateBeneficiaries should delegate to affiliationService.bulkUpdateBeneficiaries', async () => {
      const dto: BulkUpdateBeneficiariesDto = {
        beneficiaries: [{ contractPersonId: 'cp-1', name: 'Maria' }],
      };
      const res = await service.bulkUpdateBeneficiaries('contract-uuid-1', dto);
      expect(affiliationService.bulkUpdateBeneficiaries).toHaveBeenCalledWith(
        'contract-uuid-1',
        dto,
      );
      expect(res).toEqual([{ id: 'cp-1' }]);
    });

    it('removeAffiliate should delegate to affiliationService.removeAffiliate', async () => {
      await service.removeAffiliate('cp-1');
      expect(affiliationService.removeAffiliate).toHaveBeenCalledWith('cp-1', undefined);

      await service.removeAffiliate('cp-1', 'contract-1');
      expect(affiliationService.removeAffiliate).toHaveBeenCalledWith('cp-1', 'contract-1');
    });

    it('setContractTitular should delegate to affiliationService.setContractTitular', async () => {
      const dto: SetContractTitularDto = { contractPersonId: 'cp-1' };
      await service.setContractTitular('contract-uuid-1', dto);
      expect(affiliationService.setContractTitular).toHaveBeenCalledWith('contract-uuid-1', dto);
    });

    it('setBillingOwner should delegate to affiliationService.setBillingOwner', async () => {
      const dto: SetBillingOwnerDto = { contractPersonId: 'cp-1' };
      await service.setBillingOwner('contract-uuid-1', dto);
      expect(affiliationService.setBillingOwner).toHaveBeenCalledWith('contract-uuid-1', dto);
    });

    it('recalculateMonthlyAmount should delegate to affiliationService.recalculateMonthlyAmount', async () => {
      await service.recalculateMonthlyAmount('contract-uuid-1');
      expect(affiliationService.recalculateMonthlyAmount).toHaveBeenCalledWith(
        'contract-uuid-1',
        undefined,
      );
    });
  });

  describe('PDF delegates', () => {
    it('generateContractPdfBuffer should delegate to pdfService.generateContractPdfBuffer', async () => {
      const res = await service.generateContractPdfBuffer('contract-uuid-1');
      expect(pdfService.generateContractPdfBuffer).toHaveBeenCalledWith('contract-uuid-1');
      expect(res).toBeInstanceOf(Buffer);
    });

    it('generateAndUploadContractPdf should delegate to pdfService.generateAndUploadContractPdf', async () => {
      const res = await service.generateAndUploadContractPdf('contract-uuid-1');
      expect(pdfService.generateAndUploadContractPdf).toHaveBeenCalledWith('contract-uuid-1');
      expect(res).toBe('https://s3/pdf.pdf');
    });
  });

  describe('Statistics delegates', () => {
    it('getPipelineStats should delegate to statisticsService.getPipelineStats', async () => {
      const res = await service.getPipelineStats('adv-1', '08', '2026');
      expect(statisticsService.getPipelineStats).toHaveBeenCalledWith('adv-1', '08', '2026');
      expect(res.stats.totalPipeline).toBe(100);
    });

    it('getAffiliationStats should delegate to statisticsService.getAffiliationStats', async () => {
      const res = await service.getAffiliationStats(8, 2026, 'billing');
      expect(statisticsService.getAffiliationStats).toHaveBeenCalledWith(8, 2026, 'billing');
      expect(res.netChange).toBe(4);
    });
  });

  describe('Health Exclusions delegates', () => {
    it('evaluateHealthExclusions should delegate to healthExclusionsService.evaluateHealthExclusions', async () => {
      const dto = { healthDeclarations: [] };
      const mockResult = {
        suggestedExclusions: [],
        manualExclusions: [],
        allExclusions: [],
        summary: {
          totalConditionsDeclared: 0,
          totalServicesExcluded: 0,
          hasManualModifications: false,
        },
      };
      healthExclusionsService.evaluateHealthExclusions.mockResolvedValue(mockResult);

      const res = await service.evaluateHealthExclusions(dto);
      expect(healthExclusionsService.evaluateHealthExclusions).toHaveBeenCalledWith(dto);
      expect(res).toEqual(mockResult);
    });
  });
  describe('Verification delegates', () => {
    it('verifyPersonAffiliation should delegate to verificationService.verifyPersonAffiliation', async () => {
      const res = await service.verifyPersonAffiliation(TypeIdentityCard.V, '12345678');
      expect(verificationService.verifyPersonAffiliation).toHaveBeenCalledWith(
        TypeIdentityCard.V,
        '12345678',
      );
      expect(res).toEqual({ exists: true, person: null, activeContracts: [] });
    });

    it('verifyContractByCode should delegate to verificationService.verifyContractByCode', async () => {
      const res = await service.verifyContractByCode('SIR-001-00001');
      expect(verificationService.verifyContractByCode).toHaveBeenCalledWith('SIR-001-00001');
      expect(res).toEqual({ exists: true, contract: null });
    });

    it('verifyUnified should delegate to verificationService.verifyUnified', async () => {
      const res = await service.verifyUnified('query-test');
      expect(verificationService.verifyUnified).toHaveBeenCalledWith('query-test');
      expect(res).toEqual({ type: 'contract', contract: null });
    });
  });

  describe('Attachments delegates', () => {
    it('uploadAttachment should delegate to attachmentService.uploadAttachment', async () => {
      const mockFile = { originalname: 'doc.pdf' } as Express.Multer.File;
      const res = await service.uploadAttachment(mockFile);
      expect(attachmentService.uploadAttachment).toHaveBeenCalledWith(mockFile);
      expect(res).toEqual({ url: 'https://s3/doc.pdf' });
    });

    it('addAttachment should delegate to attachmentService.addAttachment', async () => {
      const mockFile = { originalname: 'doc.pdf' } as Express.Multer.File;
      const res = await service.addAttachment('contract-uuid-1', mockFile);
      expect(attachmentService.addAttachment).toHaveBeenCalledWith('contract-uuid-1', mockFile);
      expect(res).toEqual({
        url: 'https://s3/doc.pdf',
        attachments: ['https://s3/doc.pdf'],
      });
    });
  });
});
