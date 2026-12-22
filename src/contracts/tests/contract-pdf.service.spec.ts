import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AwsService } from '../../aws/aws.service';
import { PdfService } from '../../pdf/services/pdf.service';
import { PersonRole } from '../entities/contract-person.entity';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { ContractPdfService } from '../services/contract-pdf.service';

describe('ContractPdfService', () => {
  let service: ContractPdfService;
  let contractsRepository: jest.Mocked<Repository<Contract>>;
  let pdfService: jest.Mocked<PdfService>;
  let awsService: jest.Mocked<AwsService>;

  const mockContract: Contract = {
    id: 'contract-1',
    code: 'SIR-001-00001',
    status: ContractStatus.ACTIVE,
    monthlyAmount: 100,
    retentionPercentage: 0,
    advisorCommission: 0,
    excludeFromNextBilling: false,
    affiliationDate: new Date('2026-08-01'),
    renewalCount: 0,
    cutoffDay: 5,
    inactivationReason: null as unknown as string,
    contractPersons: [
      {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        isBillingOwner: true,
        person: {
          id: 'p-1',
          name: 'Juan Perez',
          typeIdentityCard: 'V',
          identityCard: '12345678',
          birthDate: new Date('1990-01-01'),
          plan: { id: 'plan-1', name: 'Plan Familiar', coverage: 5000, amount: 50 },
        },
      } as unknown as NonNullable<Contract['contractPersons']>[0],
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null as unknown as Date,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractPdfService,
        {
          provide: getRepositoryToken(Contract),
          useValue: {
            findOne: jest.fn(),
          },
        },
        {
          provide: PdfService,
          useValue: {
            generatePdf: jest.fn().mockResolvedValue(Buffer.from('pdf-binary')),
          },
        },
        {
          provide: AwsService,
          useValue: {
            uploadFile: jest
              .fn()
              .mockResolvedValue('https://s3.amazonaws.com/contracts/SIR-001-00001.pdf'),
          },
        },
      ],
    }).compile();

    service = module.get<ContractPdfService>(ContractPdfService);
    contractsRepository = module.get(getRepositoryToken(Contract));
    pdfService = module.get(PdfService);
    awsService = module.get(AwsService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('generateContractPdfBuffer', () => {
    it('should return null if contract not found', async () => {
      contractsRepository.findOne.mockResolvedValue(null);
      const res = await service.generateContractPdfBuffer('invalid-id');
      expect(res).toBeNull();
    });

    it('should generate PDF buffer successfully with formatted start, expiration dates and advisor details', async () => {
      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        startDate: new Date('2026-06-28'),
        expirationDate: new Date('2027-05-31'),
        advisor: { id: 'adv-1', code: 'ADV-001', name: 'Asesor Carlos' },
      } as unknown as Contract);
      const res = await service.generateContractPdfBuffer('contract-1');
      expect(res).toBeInstanceOf(Buffer);
      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          contractCode: 'SIR-001-00001',
          isRenewal: false,
          startDateFormatted: '28-06-2026',
          expirationDateFormatted: '31-05-2027',
          advisorCode: 'ADV-001',
          advisorName: 'Asesor Carlos',
        }),
      );
    });

    it('should set isRenewal to true and use startDate for signature date when contract has been renewed (renewalCount > 0)', async () => {
      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        affiliationDate: new Date('2025-12-09'),
        startDate: new Date('2026-12-15'),
        renewalCount: 1,
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          isRenewal: true,
          dayNumber: 15,
          monthText: 'DICIEMBRE',
          yearNumber: 2026,
        }),
      );
    });

    it('should format age in months for baby affiliate under 1 year old', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-09-30T16:00:00Z'));

      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        affiliationDate: new Date('2026-09-30'),
        contractPersons: [
          ...mockContract.contractPersons,
          {
            id: 'cp-2',
            role: PersonRole.AFILIADO,
            relationship: 'HIJO',
            person: {
              id: 'p-2',
              name: 'Bebe Perez',
              typeIdentityCard: 'PN',
              identityCard: '99999999',
              birthDate: new Date('2026-06-30'),
              plan: { id: 'plan-1', name: 'Plan Familiar', coverage: 5000, amount: 50 },
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
          {
            id: 'cp-3',
            role: PersonRole.AFILIADO,
            relationship: 'ABUELO',
            person: {
              id: 'p-3',
              name: 'Abuelo Perez',
              typeIdentityCard: 'V',
              identityCard: '11111111',
              birthDate: new Date('1942-09-30'),
              plan: { id: 'plan-1', name: 'Plan Familiar', coverage: 5000, amount: 50 },
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          beneficiaries: expect.arrayContaining([
            expect.objectContaining({
              name: 'Bebe Perez',
              age: '3 M',
            }),
            expect.objectContaining({
              name: 'Abuelo Perez',
              age: '84 A',
            }),
          ]),
          beneficiariesRow: expect.arrayContaining([
            expect.objectContaining({
              name: 'Bebe Perez',
              age: '3 MESES',
            }),
            expect.objectContaining({
              name: 'Abuelo Perez',
              age: '84 AÑOS',
            }),
          ]),
        }),
      );
    });

    it('should calculate current age in Caracas timezone instead of freezing at affiliationDate for renewed or older contracts', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-11-23T16:00:00Z'));

      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        affiliationDate: '2025-05-01',
        startDate: '2026-05-01',
        contractPersons: [
          {
            ...mockContract.contractPersons[0],
            person: {
              ...mockContract.contractPersons[0].person,
              birthDate: '1990-10-28',
            },
          },
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          titular: expect.objectContaining({
            birthDateFormatted: '28-10-1990',
            age: '36 AÑOS',
          }),
          titularRow: expect.objectContaining({
            age: '36 AÑOS',
          }),
        }),
      );
    });

    it('should format baby age in months when baby is born after the contract affiliationDate', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-09-30T16:00:00Z'));

      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        affiliationDate: '2025-01-15',
        contractPersons: [
          ...mockContract.contractPersons,
          {
            id: 'cp-baby',
            role: PersonRole.AFILIADO,
            relationship: 'HIJO',
            person: {
              id: 'p-baby',
              name: 'Bebe Nuevo',
              typeIdentityCard: 'PN',
              identityCard: '99999998',
              birthDate: '2026-06-30',
              plan: { id: 'plan-1', name: 'Plan Familiar', coverage: 5000, amount: 50 },
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          beneficiaries: expect.arrayContaining([
            expect.objectContaining({
              name: 'Bebe Nuevo',
              age: '3 M',
            }),
          ]),
          beneficiariesRow: expect.arrayContaining([
            expect.objectContaining({
              name: 'Bebe Nuevo',
              age: '3 MESES',
            }),
          ]),
        }),
      );
    });

    it('should set titularRow to null when titular has no plan assigned, and not inherit beneficiary plan', async () => {
      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        contractPersons: [
          {
            id: 'cp-titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
            plan: null,
            person: {
              id: 'p-titular',
              name: 'Carlos Titular Sin Plan',
              typeIdentityCard: 'V',
              identityCard: '12345678',
              birthDate: new Date('1985-05-10'),
              plan: null,
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
          {
            id: 'cp-beneficiary',
            role: PersonRole.AFILIADO,
            relationship: 'HIJO',
            plan: { id: 'plan-beneficiary', name: 'Plan Dorado', coverage: 10000, amount: 80 },
            person: {
              id: 'p-beneficiary',
              name: 'Hijo Beneficiario',
              typeIdentityCard: 'V',
              identityCard: '87654321',
              birthDate: new Date('2015-01-01'),
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          titularRow: null,
          beneficiariesRow: [
            expect.objectContaining({
              name: 'Hijo Beneficiario',
              planName: 'Plan Dorado',
              coverage: '10,000.00',
              monthlyCost: '80.00',
            }),
          ],
        }),
      );
    });

    it('should exclude non-insured titular (role TITULAR) from contractedPlansList, titularRow, and planName even if person has a plan from another contract', async () => {
      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        contractPersons: [
          {
            id: 'cp-titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
            plan: null,
            person: {
              id: 'p-titular',
              name: 'Carlos Titular En Dos Contratos',
              typeIdentityCard: 'V',
              identityCard: '12345678',
              birthDate: new Date('1985-05-10'),
              // Plan inherited on Person entity from another contract where Carlos IS insured
              plan: { id: 'plan-other', name: 'Plan Otro Contrato', coverage: 20000, amount: 150 },
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
          {
            id: 'cp-beneficiary',
            role: PersonRole.AFILIADO,
            relationship: 'HIJO',
            plan: { id: 'plan-beneficiary', name: 'Plan Dorado', coverage: 10000, amount: 80 },
            person: {
              id: 'p-beneficiary',
              name: 'Hijo Beneficiario',
              typeIdentityCard: 'V',
              identityCard: '87654321',
              birthDate: new Date('2015-01-01'),
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          planName: 'Plan Dorado',
          titularRow: null,
          contractedPlansList: [
            {
              name: 'PLAN DORADO',
              count: 1,
              coverage: '10,000.00',
              unitCost: '80.00',
              totalCost: '80.00',
            },
          ],
          beneficiaries: [
            expect.objectContaining({
              name: 'Hijo Beneficiario',
              planName: 'Plan Dorado',
            }),
          ],
          beneficiariesRow: [
            expect.objectContaining({
              name: 'Hijo Beneficiario',
              planName: 'Plan Dorado',
              coverage: '10,000.00',
              monthlyCost: '80.00',
            }),
          ],
        }),
      );
    });

    it('should include titularRow and contractedPlansList when titular is insured (role AFILIADO + isBillingOwner)', async () => {
      contractsRepository.findOne.mockResolvedValue({
        ...mockContract,
        contractPersons: [
          {
            id: 'cp-titular',
            role: PersonRole.AFILIADO,
            isBillingOwner: true,
            plan: { id: 'plan-titular', name: 'Plan Platino', coverage: 15000, amount: 120 },
            person: {
              id: 'p-titular',
              name: 'Carlos Titular Con Plan',
              typeIdentityCard: 'V',
              identityCard: '12345678',
              birthDate: new Date('1985-05-10'),
            },
          } as unknown as NonNullable<Contract['contractPersons']>[0],
        ],
      } as unknown as Contract);

      await service.generateContractPdfBuffer('contract-1');

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-affiliation',
        expect.objectContaining({
          titularRow: expect.objectContaining({
            name: 'Carlos Titular Con Plan',
            planName: 'Plan Platino',
            coverage: '15,000.00',
            monthlyCost: '120.00',
          }),
          contractedPlansList: [
            {
              name: 'PLAN PLATINO',
              count: 1,
              coverage: '15,000.00',
              unitCost: '120.00',
              totalCost: '120.00',
            },
          ],
        }),
      );
    });
  });

  describe('generateAndUploadContractPdf', () => {
    it('should generate buffer and upload to S3', async () => {
      contractsRepository.findOne.mockResolvedValue(mockContract);
      const res = await service.generateAndUploadContractPdf('contract-1');
      expect(res).toBe('https://s3.amazonaws.com/contracts/SIR-001-00001.pdf');
      expect(awsService.uploadFile).toHaveBeenCalled();
    });
  });
});
