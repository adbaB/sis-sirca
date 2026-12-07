import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import {
  ContractCoveragePeriod,
  CoveragePeriodStatus,
} from '../../contracts/entities/contract-coverage-period.entity';
import { PersonRole } from '../../contracts/entities/contract-person.entity';
import {
  EventualityMovement,
  MovementCategory,
} from '../../eventualities/entities/eventuality-movement.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import { PdfService } from '../../pdf/services/pdf.service';
import { EventualityAccountStatementService } from './eventuality-account-statement.service';

describe('EventualityAccountStatementService', () => {
  let service: EventualityAccountStatementService;
  let pdfService: PdfService;

  const mockPeriod = {
    id: 'period-1',
    contractId: '11111111-1111-4111-8111-111111111111',
    contractPersonId: '22222222-2222-4222-8222-222222222222',
    periodNumber: 1,
    startDate: '2026-01-01',
    expirationDate: '2026-12-31',
    status: CoveragePeriodStatus.ACTIVE,
    initialCoverage: 3000,
    reservedCoverage: 200,
    consumedCoverage: 500,
    remainingCoverage: 2300,
    contract: { code: 'SIR-2026-001', portfolio: { name: 'Corporativa' } },
    contractPerson: {
      role: PersonRole.TITULAR,
      plan: { name: 'Plan Dorado' },
      person: {
        id: 'person-1',
        typeIdentityCard: 'V',
        identityCard: '12345678',
        name: 'Juan Perez',
      },
    },
  } as unknown as ContractCoveragePeriod;

  const mockEventuality = {
    id: 'evt-1',
    coveragePeriodId: 'period-1',
    claimNumber: 'SIN-2026-001',
    type: EventualityType.EMERGENCY,
    status: EventualityStatus.CLOSED,
    clinicName: 'Clinica Central',
    doctor: null,
    totalCost: 600,
    totalCoverageDeducted: 500,
    reservedCoverageAmount: 0,
    createdAt: new Date('2026-06-10T15:00:00Z'),
  } as unknown as Eventuality;

  const mockMovement = {
    id: 'mov-1',
    eventualityId: 'evt-1',
    coveragePeriodId: 'period-1',
    category: MovementCategory.FACTURA_GLOBAL,
    description: 'Liquidacion emergencia',
    costAmount: 600,
    coverageDeductedAmount: 500,
    consumesLimit: true,
    createdAt: new Date('2026-06-10T16:00:00Z'),
  } as unknown as EventualityMovement;

  const makeQb = <T>(items: T[]) => ({
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue(items),
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EventualityAccountStatementService,
        {
          provide: getRepositoryToken(ContractCoveragePeriod),
          useValue: { createQueryBuilder: vi.fn(() => makeQb([mockPeriod])) },
        },
        {
          provide: getRepositoryToken(Eventuality),
          useValue: { createQueryBuilder: vi.fn(() => makeQb([mockEventuality])) },
        },
        {
          provide: getRepositoryToken(EventualityMovement),
          useValue: { find: vi.fn().mockResolvedValue([mockMovement]) },
        },
        {
          provide: PdfService,
          useValue: { generatePdf: vi.fn().mockResolvedValue(Buffer.from('pdf-bytes')) },
        },
      ],
    }).compile();

    service = module.get(EventualityAccountStatementService);
    pdfService = module.get(PdfService);
  });

  describe('scope & date validation', () => {
    it('throws BadRequestException when only one date is provided', async () => {
      await expect(
        service.buildGeneralData({
          contractId: '11111111-1111-4111-8111-111111111111',
          startDate: '2026-01-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when startDate is after endDate', async () => {
      await expect(
        service.buildGeneralData({
          contractId: '11111111-1111-4111-8111-111111111111',
          startDate: '2026-06-10',
          endDate: '2026-06-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when no subject identifier and no date range are passed', async () => {
      await expect(service.buildGeneralData({})).rejects.toThrow(BadRequestException);
    });
  });

  describe('Excel & PDF generation', () => {
    const query = { contractId: '11111111-1111-4111-8111-111111111111' };

    it('generates valid General ExcelJS workbook with 2 sheets', async () => {
      const buffer = await service.generateGeneralExcel(query);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);

      expect(wb.getWorksheet('Estado de Cuenta General')).toBeDefined();
      expect(wb.getWorksheet('Resumen por Tipo')).toBeDefined();
    });

    it('calls PdfService for General statement with landscape: true', async () => {
      const buf = await service.generateGeneralPdf(query);
      expect(buf).toBeInstanceOf(Buffer);
      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'eventuality-statement-general',
        expect.objectContaining({ hasRows: true }),
        { landscape: true },
      );
    });

    it('generates valid Detailed ExcelJS workbook with 1 hierarchical sheet', async () => {
      const buffer = await service.generateDetailedExcel(query);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);

      const sheet = wb.getWorksheet('Estado de Cuenta Detallado');
      expect(sheet).toBeDefined();
      expect(sheet!.rowCount).toBeGreaterThan(6);
    });

    it('calls PdfService for Detailed statement with landscape: true', async () => {
      const buf = await service.generateDetailedPdf(query);
      expect(buf).toBeInstanceOf(Buffer);
      expect(pdfService.generatePdf).toHaveBeenCalledWith(
        'eventuality-statement-detailed',
        expect.objectContaining({ hasBlocks: true }),
        { landscape: true },
      );
    });
  });
});
