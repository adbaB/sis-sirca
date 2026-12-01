import { EventualityStatus, EventualityType } from '../../eventualities/enums/eventuality.enum';
import { MovementCategory } from '../../eventualities/entities/eventuality-movement.entity';
import { CoveragePeriodStatus } from '../../contracts/entities/contract-coverage-period.entity';
import { PersonRole } from '../../contracts/entities/contract-person.entity';
import {
  buildDetailedStatementBlocks,
  buildGeneralStatementRows,
  calculateEventualityPatientExcess,
  calculateUsagePercentage,
  DetailedEventualityInput,
  DetailedMovementInput,
  StatementPeriodInput,
} from './eventuality-statement.helper';

describe('eventuality-statement.helper', () => {
  describe('calculateUsagePercentage', () => {
    it('returns 0 when initialCoverage is 0 or negative', () => {
      expect(calculateUsagePercentage(0, 100, 50)).toBe(0);
      expect(calculateUsagePercentage(-10, 50, 0)).toBe(0);
    });

    it('calculates percentage from consumed + reserved and caps at 100', () => {
      expect(calculateUsagePercentage(1000, 250.5, 100)).toBe(35.05);
      expect(calculateUsagePercentage(500, 450, 100)).toBe(100);
    });
  });

  describe('calculateEventualityPatientExcess', () => {
    it('returns 0 for CANCELLED or REJECTED eventualities', () => {
      expect(calculateEventualityPatientExcess(EventualityStatus.CANCELLED, 500, 0, 0)).toBe(0);
      expect(calculateEventualityPatientExcess(EventualityStatus.REJECTED, 500, 100, 0)).toBe(0);
    });

    it('uses only totalCoverageDeducted for CLOSED eventualities', () => {
      expect(calculateEventualityPatientExcess(EventualityStatus.CLOSED, 350.75, 300, 50)).toBe(
        50.75,
      );
      expect(calculateEventualityPatientExcess(EventualityStatus.CLOSED, 200, 250, 0)).toBe(0);
    });

    it('includes reservedCoverageAmount for open eventualities so reserves do not look like excess', () => {
      expect(
        calculateEventualityPatientExcess(EventualityStatus.CLINIC_PROCESS, 1000, 200, 600),
      ).toBe(200);
      expect(
        calculateEventualityPatientExcess(EventualityStatus.PENDING_APPROVAL, 500, 0, 500),
      ).toBe(0);
    });
  });

  describe('buildGeneralStatementRows', () => {
    const periods: StatementPeriodInput[] = [
      {
        id: 'period-1',
        contractId: 'contract-1',
        contractCode: 'SIR-2026-001',
        portfolioName: 'Cartera Corporativa',
        contractPersonId: 'cp-1',
        personId: 'person-1',
        identityCard: 'V-12345678',
        personName: 'Maria Perez',
        role: PersonRole.TITULAR,
        planName: 'Plan Dorado',
        periodNumber: 1,
        startDate: '2026-01-01',
        expirationDate: '2026-12-31',
        status: CoveragePeriodStatus.ACTIVE,
        initialCoverage: 5000,
        reservedCoverage: 300,
        consumedCoverage: 1200,
        remainingCoverage: 3500,
      },
    ];

    const eventualities: DetailedEventualityInput[] = [
      {
        id: 'evt-1',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-001',
        type: EventualityType.APS,
        status: EventualityStatus.CLOSED,
        clinicName: null,
        doctorName: 'Dra. Gomez',
        totalCost: 120,
        totalCoverageDeducted: 120,
        reservedCoverageAmount: 0,
        createdAt: new Date('2026-02-10T14:00:00Z'),
      },
      {
        id: 'evt-2',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-002',
        type: EventualityType.CONSULTATION,
        status: EventualityStatus.CLOSED,
        clinicName: null,
        doctorName: 'Dr. Ruiz',
        totalCost: 180,
        totalCoverageDeducted: 150,
        reservedCoverageAmount: 0,
        createdAt: new Date('2026-03-05T15:00:00Z'),
      },
      {
        id: 'evt-3',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-003',
        type: EventualityType.STUDY,
        status: EventualityStatus.CLOSED,
        clinicName: 'Lab Central',
        doctorName: null,
        totalCost: 250,
        totalCoverageDeducted: 230,
        reservedCoverageAmount: 0,
        createdAt: new Date('2026-04-01T16:00:00Z'),
      },
      {
        id: 'evt-4',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-004',
        type: EventualityType.EMERGENCY,
        status: EventualityStatus.CLOSED,
        clinicName: 'Clinica Norte',
        doctorName: null,
        totalCost: 800,
        totalCoverageDeducted: 700,
        reservedCoverageAmount: 0,
        createdAt: new Date('2026-05-01T18:00:00Z'),
      },
      {
        id: 'evt-5',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-005',
        type: EventualityType.HOSPITALIZATION,
        status: EventualityStatus.CLINIC_PROCESS,
        clinicName: 'Clinica Sur',
        doctorName: null,
        totalCost: 400,
        totalCoverageDeducted: 0,
        reservedCoverageAmount: 300,
        createdAt: new Date('2026-06-01T19:00:00Z'),
      },
      {
        id: 'evt-cancelled',
        coveragePeriodId: 'period-1',
        claimNumber: 'SIN-999',
        type: EventualityType.EMERGENCY,
        status: EventualityStatus.CANCELLED,
        clinicName: 'Clinica X',
        doctorName: null,
        totalCost: 9999,
        totalCoverageDeducted: 0,
        reservedCoverageAmount: 0,
        createdAt: new Date('2026-06-02T19:00:00Z'),
      },
    ];

    it('aggregates all 5 EventualityTypes, excludes CANCELLED/REJECTED, and computes typeSummary', () => {
      const result = buildGeneralStatementRows(periods, eventualities);

      expect(result.rows).toHaveLength(1);
      const row = result.rows[0];
      expect(row.usagePercentage).toBe(30); // (1200 + 300) / 5000 = 30%
      expect(row.eventualityCount).toBe(5);
      expect(row.byType[EventualityType.APS]).toEqual({
        count: 1,
        coveredAmount: 120,
        totalCost: 120,
        patientExcess: 0,
      });
      expect(row.byType[EventualityType.CONSULTATION].coveredAmount).toBe(150);
      expect(row.byType[EventualityType.STUDY].coveredAmount).toBe(230);
      expect(row.byType[EventualityType.EMERGENCY].coveredAmount).toBe(700);
      expect(row.byType[EventualityType.HOSPITALIZATION].count).toBe(1);
      // Patient excess: evt-2 (30) + evt-3 (20) + evt-4 (100) + evt-5 (400-300=100) = 250
      expect(row.patientExcessTotal).toBe(250);
      expect(result.totals.patientExcessTotal).toBe(250);
      expect(result.typeSummary).toHaveLength(5);
    });
  });

  describe('buildDetailedStatementBlocks', () => {
    const periods: StatementPeriodInput[] = [
      {
        id: 'period-1',
        contractId: 'contract-1',
        contractCode: 'SIR-2026-010',
        portfolioName: 'General',
        contractPersonId: 'cp-1',
        personId: 'person-1',
        identityCard: 'V-20111222',
        personName: 'Carlos Mendez',
        role: PersonRole.AFILIADO,
        planName: 'Plan Basico',
        periodNumber: 2,
        startDate: '2026-01-01',
        expirationDate: '2026-12-31',
        status: CoveragePeriodStatus.ACTIVE,
        initialCoverage: 1000,
        reservedCoverage: 100,
        consumedCoverage: 850,
        remainingCoverage: 50,
      },
    ];

    it('computes opening balance before startDate Caracas, chronological runningRemainingBalance floored at 0, and leaks ZERO clinical/item fields', () => {
      const eventualities: (DetailedEventualityInput & {
        extractionDetails?: unknown;
        treatmentItems?: unknown;
        medicalReportNotes?: string;
        cie10Code?: string;
      })[] = [
        {
          id: 'evt-prior',
          coveragePeriodId: 'period-1',
          claimNumber: 'SIN-010',
          type: EventualityType.APS,
          status: EventualityStatus.CLOSED,
          clinicName: null,
          doctorName: 'Dr. Silva',
          totalCost: 200,
          totalCoverageDeducted: 200,
          reservedCoverageAmount: 0,
          createdAt: new Date('2026-02-15T14:00:00Z'),
          extractionDetails: [{ item: 'SECRET_ITEM' }],
          treatmentItems: [{ drug: 'SECRET_DRUG' }],
          medicalReportNotes: 'CONFIDENTIAL_CLINICAL_NOTE',
          cie10Code: 'J00',
        },
        {
          id: 'evt-in-range',
          coveragePeriodId: 'period-1',
          claimNumber: 'SIN-011',
          type: EventualityType.EMERGENCY,
          status: EventualityStatus.CLOSED,
          clinicName: 'Clinica Avila',
          doctorName: null,
          totalCost: 900,
          totalCoverageDeducted: 850,
          reservedCoverageAmount: 0,
          createdAt: new Date('2026-03-10T16:00:00Z'),
          extractionDetails: [{ item: 'SHOULD_NOT_APPEAR' }],
          treatmentItems: [{ drug: 'SHOULD_NOT_APPEAR' }],
          medicalReportNotes: 'DIAGNOSIS_CIE10_A09',
        },
        {
          id: 'evt-rejected',
          coveragePeriodId: 'period-1',
          claimNumber: 'SIN-012',
          type: EventualityType.STUDY,
          status: EventualityStatus.REJECTED,
          clinicName: 'Lab X',
          doctorName: null,
          totalCost: 300,
          totalCoverageDeducted: 0,
          reservedCoverageAmount: 0,
          createdAt: new Date('2026-03-12T16:00:00Z'),
        },
      ];

      const movements: DetailedMovementInput[] = [
        {
          id: 'mov-1',
          eventualityId: 'evt-prior',
          coveragePeriodId: 'period-1',
          category: MovementCategory.SERVICIO,
          description: 'Consulta APS previa',
          costAmount: 200,
          coverageDeductedAmount: 200,
          consumesLimit: true,
          createdAt: new Date('2026-02-15T14:30:00Z'),
        },
        {
          id: 'mov-2',
          eventualityId: 'evt-in-range',
          coveragePeriodId: 'period-1',
          category: MovementCategory.HONORARIOS,
          description: 'Honorarios emergencia',
          costAmount: 500,
          coverageDeductedAmount: 500,
          consumesLimit: true,
          createdAt: new Date('2026-03-10T16:30:00Z'),
        },
        {
          id: 'mov-3',
          eventualityId: 'evt-in-range',
          coveragePeriodId: 'period-1',
          category: MovementCategory.MEDICAMENTO,
          description: 'Insumos emergencia',
          costAmount: 400,
          coverageDeductedAmount: 350,
          consumesLimit: true,
          createdAt: new Date('2026-03-10T17:00:00Z'),
        },
      ];

      const result = buildDetailedStatementBlocks(periods, eventualities, movements, {
        startDate: '2026-03-01',
        endDate: '2026-03-31',
      });

      expect(result.blocks).toHaveLength(1);
      const block = result.blocks[0];
      expect(block.openingBalance).toBe(800); // 1000 - 200 prior
      expect(block.eventualities).toHaveLength(1);
      expect(block.eventualities[0].claimNumber).toBe('SIN-011');
      expect(block.eventualities[0].patientExcessAmount).toBe(50);
      expect(block.eventualities[0].movements).toHaveLength(2);
      expect(block.eventualities[0].movements[0].runningRemainingBalance).toBe(300); // 800 - 500
      expect(block.eventualities[0].movements[1].runningRemainingBalance).toBe(0); // max(0, 300 - 350)

      // Zero PHI / Zero consumption item breakdown check
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('extractionDetails');
      expect(serialized).not.toContain('treatmentItems');
      expect(serialized).not.toContain('medicalReportNotes');
      expect(serialized).not.toContain('SHOULD_NOT_APPEAR');
      expect(serialized).not.toContain('DIAGNOSIS_CIE10');
    });
  });
});
