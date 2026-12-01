import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { Repository } from 'typeorm';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { PaymentStatus } from '../billing/payments/entities/payment.entity';
import { PdfService } from '../pdf/services/pdf.service';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  let service: ReportsService;
  let invoiceRepo: Repository<Invoice>;
  let pdfService: PdfService;

  const mockInvoices = [
    {
      id: 'inv-1',
      billingMonth: '2026-11',
      totalAmount: 120,
      status: 'PAID',
      contract: {
        code: 'SIR-2026-001',
        monthlyAmount: 120,
        advisor: { name: 'Carlos Perez', code: '001' },
        contractPersons: [
          {
            isBillingOwner: true,
            person: {
              typeIdentityCard: 'V',
              identityCard: '12345678',
              name: 'Ana Rodriguez',
            },
          },
        ],
      },
      payments: [
        {
          status: PaymentStatus.COMPLETED,
          amount: 120,
          amountBs: 5400.5,
          paymentDate: new Date('2026-11-10T14:00:00Z'),
        },
      ],
    },
  ] as unknown as Invoice[];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: getRepositoryToken(Invoice),
          useValue: {
            find: vi.fn().mockResolvedValue(mockInvoices),
          },
        },
        {
          provide: PdfService,
          useValue: {
            generatePdf: vi.fn().mockResolvedValue(Buffer.from('pdf-buffer')),
          },
        },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
    invoiceRepo = module.get<Repository<Invoice>>(getRepositoryToken(Invoice));
    pdfService = module.get<PdfService>(PdfService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
    expect(invoiceRepo).toBeDefined();
  });

  describe('generateExcel', () => {
    it('formats column 6 (MONTO PAGADO (Bs)) with Bs. currency format and aligns TOTAL GENERAL across all 10 columns', async () => {
      const buffer = await service.generateExcel(2026, 11);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

      const ws = workbook.getWorksheet('Contratos');
      expect(ws).toBeDefined();

      // Row 1: Title, Row 2: Generated, Row 3: Blank, Row 4: Headers, Row 5: Data, Row 6: TOTAL GENERAL
      const dataRow = ws!.getRow(5);
      expect(dataRow.getCell(1).value).toBe('SIR-2026-001');
      expect(dataRow.getCell(6).value).toBe(5400.5);
      expect(dataRow.getCell(6).numFmt).toBe('"Bs. "#,##0.00');

      const grandTotalRow = ws!.getRow(6);
      expect(grandTotalRow.getCell(1).value).toBe('TOTAL GENERAL');
      expect(grandTotalRow.getCell(6).value).toBe(5400.5);
      expect(grandTotalRow.getCell(6).numFmt).toBe('"Bs. "#,##0.00');

      // Verify all 10 columns are populated and styled on TOTAL GENERAL (1..10)
      expect(grandTotalRow.cellCount).toBe(10);
      expect(grandTotalRow.getCell(10).value).toBe('');
      expect(grandTotalRow.getCell(10).fill).toMatchObject({
        type: 'pattern',
        pattern: 'solid',
      });
    });
  });

  describe('generatePdf', () => {
    it('calls PdfService with contract-report template and landscape option', async () => {
      const buffer = await service.generatePdf(2026, 11);
      expect(buffer).toBeInstanceOf(Buffer);
      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'contract-report',
        expect.objectContaining({
          month: 11,
          year: 2026,
          monthLabel: 'Noviembre',
          rows: expect.arrayContaining([
            expect.objectContaining({
              contractCode: 'SIR-2026-001',
              paidAmountBs: 5400.5,
            }),
          ]),
        }),
        { landscape: true },
      );
    });
  });
});
