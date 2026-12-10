import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { In } from 'typeorm';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { PaymentStatus } from '../billing/payments/entities/payment.entity';
import { ContractStatus } from '../contracts/entities/contract.entity';
import { PdfService } from '../pdf/services/pdf.service';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let invoiceRepository: { find: jest.Mock };
  let pdfService: { generatePdf: jest.Mock };

  const buildMockInvoice = (overrides?: Partial<Record<string, unknown>>) => ({
    id: 'inv-1',
    billingMonth: '2026-04',
    totalAmount: 100,
    status: 'PENDING',
    payments: [],
    contract: {
      code: 'CTR-001',
      status: ContractStatus.ACTIVE,
      monthlyAmount: 100,
      advisor: { name: 'Ana Perez', code: 'ADV-01' },
      contractPersons: [
        {
          isBillingOwner: true,
          person: {
            typeIdentityCard: 'V',
            identityCard: '12345678',
            name: 'Juan Gomez',
          },
        },
      ],
    },
    ...overrides,
  });

  beforeEach(async () => {
    invoiceRepository = {
      find: jest.fn().mockResolvedValue([]),
    };
    pdfService = {
      generatePdf: jest.fn().mockResolvedValue(Buffer.from('pdf-buffer')),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: getRepositoryToken(Invoice),
          useValue: invoiceRepository,
        },
        {
          provide: PdfService,
          useValue: pdfService,
        },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  describe('getContractDetailReport', () => {
    it('should query only ACTIVE and SUSPENDED contracts by default', async () => {
      invoiceRepository.find.mockResolvedValue([buildMockInvoice()]);

      const rows = await service.getContractDetailReport(2026, 4);

      expect(invoiceRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            billingMonth: '2026-04',
            contract: {
              status: In([ContractStatus.ACTIVE, ContractStatus.SUSPENDED]),
            },
          },
        }),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].contractStatus).toBe('ACTIVO');
      expect(rows[0].contractStatusClass).toBe('active');
    });

    it('should include INACTIVE contracts when includeInactive is true', async () => {
      const inactiveInvoice = buildMockInvoice({
        id: 'inv-2',
        status: 'PENDING',
        contract: {
          code: 'CTR-002',
          status: ContractStatus.INACTIVE,
          monthlyAmount: 80,
          advisor: null,
          contractPersons: [
            {
              isBillingOwner: true,
              person: {
                typeIdentityCard: 'V',
                identityCard: '87654321',
                name: 'Maria Lopez',
              },
            },
          ],
        },
      });
      const suspendedInvoice = buildMockInvoice({
        id: 'inv-3',
        status: 'PARTIAL',
        payments: [
          {
            status: PaymentStatus.COMPLETED,
            amount: 40,
            amountBs: 1600,
            paymentDate: '2026-04-10',
          },
        ],
        contract: {
          code: 'CTR-003',
          status: ContractStatus.SUSPENDED,
          monthlyAmount: 100,
          advisor: { name: 'Carlos Ruiz', code: 'ADV-02' },
          contractPersons: [],
        },
      });
      invoiceRepository.find.mockResolvedValue([inactiveInvoice, suspendedInvoice]);

      const rows = await service.getContractDetailReport(2026, 4, true);

      expect(invoiceRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            billingMonth: '2026-04',
            contract: {
              status: In([
                ContractStatus.ACTIVE,
                ContractStatus.SUSPENDED,
                ContractStatus.INACTIVE,
              ]),
            },
          },
        }),
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        contractCode: 'CTR-002',
        contractStatus: 'INACTIVO',
        contractStatusClass: 'inactive',
        invoiceStatus: 'PENDIENTE',
        advisorName: 'Sin asesor',
      });
      expect(rows[1]).toMatchObject({
        contractCode: 'CTR-003',
        contractStatus: 'SUSPENDIDO',
        contractStatusClass: 'suspended',
        invoiceStatus: 'PARCIAL',
        paidAmountUsd: 40,
        paidAmountBs: 1600,
      });
    });
  });

  describe('generateExcel', () => {
    it('should include ESTADO CONTRATO column and inactive note when includeInactive is true', async () => {
      invoiceRepository.find.mockResolvedValue([
        buildMockInvoice({
          contract: {
            code: 'CTR-010',
            status: ContractStatus.INACTIVE,
            monthlyAmount: 50,
            advisor: { name: 'Ana Perez', code: 'ADV-01' },
            contractPersons: [
              {
                isBillingOwner: true,
                person: {
                  typeIdentityCard: 'V',
                  identityCard: '11111111',
                  name: 'Pedro Diaz',
                },
              },
            ],
          },
          totalAmount: 50,
        }),
      ]);

      const buffer = await service.generateExcel(2026, 4, true);

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      const ws = workbook.getWorksheet('Contratos');
      expect(ws).toBeDefined();

      expect(String(ws!.getRow(2).getCell(1).value)).toContain('Incluye contratos inactivos');
      expect(ws!.getRow(4).getCell(3).value).toBe('ESTADO CONTRATO');
      expect(ws!.getRow(5).getCell(3).value).toBe('INACTIVO');
      expect(ws!.getRow(5).getCell(4).value).toBe(50);
      expect(ws!.getRow(6).getCell(1).value).toBe('TOTAL GENERAL');
      expect(ws!.getRow(6).getCell(4).value).toBe(50);
    });
  });

  describe('generatePdf', () => {
    it('should pass includeInactive and contractStatus fields to pdfService', async () => {
      invoiceRepository.find.mockResolvedValue([buildMockInvoice()]);

      await service.generatePdf(2026, 4, true);

      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-report',
        expect.objectContaining({
          month: 4,
          year: 2026,
          includeInactive: true,
          rows: expect.arrayContaining([
            expect.objectContaining({
              contractCode: 'CTR-001',
              contractStatus: 'ACTIVO',
              contractStatusClass: 'active',
            }),
          ]),
        }),
        { landscape: true },
      );
    });
  });
});
