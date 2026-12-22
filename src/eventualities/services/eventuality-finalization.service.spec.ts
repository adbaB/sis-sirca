import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractPersonExclusion } from '../../contracts/entities/contract-person-exclusion.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { ExchangeRateService } from '../../exchange-rate/services/exchange-rate.service';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { PlanService } from '../../plans/entities/plan-service.entity';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityMovement } from '../entities/eventuality-movement.entity';
import { EventualityProviderInvoice } from '../entities/eventuality-provider-invoice.entity';
import { EventualityFinalizationService } from './eventuality-finalization.service';

describe('EventualityFinalizationService', () => {
  let service: EventualityFinalizationService;
  let mockDataSource: Partial<DataSource>;
  let mockCoveragePeriodService: Partial<CoveragePeriodService>;
  let mockExchangeRateService: Partial<ExchangeRateService>;
  let mockSystemSettingsService: Partial<SystemSettingsService>;
  let repos: Map<unknown, Record<string, ReturnType<typeof vi.fn>>>;

  beforeEach(() => {
    repos = new Map();
    const getRepo = (entity: unknown) => {
      if (!repos.has(entity)) {
        repos.set(entity, {
          findOne: vi.fn(),
          find: vi.fn().mockResolvedValue([]),
          create: vi.fn((d: Record<string, unknown>) => d),
          save: vi.fn(async (d: Record<string, unknown>) => d),
          delete: vi.fn().mockResolvedValue({ affected: 0 }),
        });
      }
      return repos.get(entity)!;
    };

    const mockManager = { getRepository: vi.fn(getRepo) };
    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        isTransactionActive: false,
        manager: mockManager,
      }),
    };

    mockCoveragePeriodService = {
      releaseAndDeductCoverage: vi.fn().mockResolvedValue({}),
      updateLockedCoverageAmount: vi.fn().mockResolvedValue({}),
      updateLockedCoverageWithCap: vi.fn().mockResolvedValue({
        period: { id: 'period-1', remainingCoverage: 0 },
        actualLockedAmount: 300,
        excessAmount: 200,
      }),
    };

    mockExchangeRateService = {
      getLatestExchangeRateOnOrBefore: vi
        .fn()
        .mockResolvedValue({ rateUsd: 50, date: '2026-11-26' }),
    };

    mockSystemSettingsService = {
      getNumeric: vi.fn().mockResolvedValue(80),
    };

    service = new EventualityFinalizationService(
      mockDataSource as DataSource,
      mockCoveragePeriodService as CoveragePeriodService,
      mockExchangeRateService as ExchangeRateService,
      mockSystemSettingsService as SystemSettingsService,
    );
  });

  it('caps HOSPITALIZATION deduction at remaining available coverage and uses Hospitalización movement description', async () => {
    const evt = {
      id: 'evt-hosp-1',
      claimNumber: '2026000100',
      type: EventualityType.HOSPITALIZATION,
      status: EventualityStatus.UNDER_ADMIN_REVIEW,
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 200,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityProviderInvoice, {
      find: vi.fn().mockResolvedValue([{ id: 'inv-1' }]),
    });
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([
        {
          category: ConsumptionCategory.SERVICIO,
          status: ExtractionStatus.EXTRACTED,
          totalCost: 250, // 250 * 2.0 = 500 required, but only 300 available
        },
      ]),
    });
    repos.set(ContractCoveragePeriod, {
      findOne: vi.fn().mockResolvedValue({
        id: 'period-1',
        initialCoverage: 1000,
        consumedCoverage: 700,
        reservedCoverage: 200, // otherReserved = 0, available = 300
      }),
    });
    let savedMovements: Array<{ description: string; coverageDeductedAmount: number }> = [];
    repos.set(EventualityMovement, {
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => {
        savedMovements = d;
        return d;
      }),
    });

    const closed = await service.finalizeEmergency('evt-hosp-1');

    expect(closed.status).toBe(EventualityStatus.CLOSED);
    expect(closed.totalCost).toBe(250);
    expect(closed.totalCoverageDeducted).toBe(300);
    expect(mockCoveragePeriodService.releaseAndDeductCoverage).toHaveBeenCalledWith(
      'period-1',
      200,
      300,
      expect.anything(),
    );
    expect(savedMovements[0].description).toContain('Hospitalización');
    expect(savedMovements[0].coverageDeductedAmount).toBe(300);
  });

  it('requires at least 1 provider invoice to finalize STUDY and closes when present', async () => {
    const evt = {
      id: 'evt-study-1',
      claimNumber: '2026000200',
      type: EventualityType.STUDY,
      status: EventualityStatus.WAITING_INVOICE,
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 100,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityProviderInvoice, {
      find: vi.fn().mockResolvedValue([]),
    });

    await expect(service.finalizeEmergency('evt-study-1')).rejects.toThrow(
      InvalidDomainOperationException,
    );

    repos.set(EventualityProviderInvoice, {
      find: vi.fn().mockResolvedValue([{ id: 'inv-study-1' }]),
    });
    repos.set(EventualityExtractionDetail, {
      find: vi
        .fn()
        .mockResolvedValue([
          { category: ConsumptionCategory.SERVICIO, status: ExtractionStatus.ADDED, totalCost: 50 },
        ]),
    });
    repos.set(ContractCoveragePeriod, {
      findOne: vi.fn().mockResolvedValue({
        id: 'period-1',
        initialCoverage: 1000,
        consumedCoverage: 0,
        reservedCoverage: 100,
      }),
    });
    repos.set(EventualityMovement, {
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const closed = await service.finalizeEmergency('evt-study-1');
    expect(closed.status).toBe(EventualityStatus.CLOSED);
  });

  it('preserves cutoffDate, sourceFileUrl, medicalServiceId and uses updateLockedCoverageWithCap for HOSPITALIZATION', async () => {
    const evt = {
      id: 'evt-hosp-2',
      type: EventualityType.HOSPITALIZATION,
      status: EventualityStatus.CLINIC_PROCESS,
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 100,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    const prevDate = new Date('2026-11-20');
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'item-1',
          cutoffDate: prevDate,
          sourceFileUrl: 'https://s3/corte1.pdf',
          medicalServiceId: 'srv-1',
        },
      ]),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const updated = await service.updateExtractionDetails('evt-hosp-2', {
      items: [
        {
          id: 'item-1',
          itemName: 'Día cama UCI',
          quantity: 1,
          unitCost: 250,
          category: ConsumptionCategory.SERVICIO,
        },
      ],
    });

    expect(mockCoveragePeriodService.updateLockedCoverageWithCap).toHaveBeenCalledWith(
      'period-1',
      100,
      500,
      expect.anything(),
    );
    expect(updated.reservedCoverageAmount).toBe(300);
    expect(updated.extractionDetails![0].cutoffDate).toEqual(prevDate);
    expect(updated.extractionDetails![0].sourceFileUrl).toBe('https://s3/corte1.pdf');
    expect(updated.extractionDetails![0].medicalServiceId).toBe('srv-1');
  });

  it('preserves FIXED_CHARGE sourceType when editing a fixed charge item in updateExtractionDetails', async () => {
    const evt = {
      id: 'evt-fc-edit',
      type: EventualityType.EMERGENCY,
      status: EventualityStatus.CLINIC_PROCESS,
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 40,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([
        {
          id: 'fc-row-1',
          sourceType: ExtractionSourceType.FIXED_CHARGE,
          category: ConsumptionCategory.SERVICIO,
          itemName: 'Derecho de sala',
          quantity: 1,
          unitCost: 20,
          totalCost: 20,
          calculatedSalePrice: 40,
          status: ExtractionStatus.ADDED,
        },
      ]),
      delete: vi.fn().mockResolvedValue({ affected: 1 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const updated = await service.updateExtractionDetails('evt-fc-edit', {
      items: [
        {
          id: 'fc-row-1',
          itemName: 'Derecho de sala ajustado',
          quantity: 1,
          unitCost: 30,
          category: ConsumptionCategory.SERVICIO,
        },
      ],
    });

    expect(updated.extractionDetails![0].sourceType).toBe(ExtractionSourceType.FIXED_CHARGE);
    expect(updated.totalCost).toBe(30);
    expect(updated.reservedCoverageAmount).toBe(60);
  });

  it('transitions STUDY from SCHEDULED to UNDER_ADMIN_REVIEW on updateExtractionDetails', async () => {
    const evt = {
      id: 'evt-study-2',
      type: EventualityType.STUDY,
      status: EventualityStatus.SCHEDULED,
      contractPersonId: 'cp-1',
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 0,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        plan: { id: 'plan-1', name: 'Oro' },
        contract: { id: 'c-1', affiliationDate: new Date('2025-01-01') },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi.fn().mockResolvedValue({
        id: 'srv-doppler',
        name: 'Eco Doppler',
        categoryId: 'cat-img',
      }),
    });
    repos.set(PlanService, {
      findOne: vi.fn().mockResolvedValue({ waitingPeriodDays: 0 }),
    });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const updated = await service.updateExtractionDetails('evt-study-2', {
      items: [
        {
          itemName: 'Eco Doppler',
          quantity: 1,
          unitCost: 40,
          category: ConsumptionCategory.SERVICIO,
          medicalServiceId: 'srv-doppler',
        },
      ],
    });

    expect(updated.status).toBe(EventualityStatus.UNDER_ADMIN_REVIEW);
    expect(updated.extractionDetails![0].medicalServiceId).toBe('srv-doppler');
  });

  it('rejects out-of-plan medicalServiceId on STUDY updateExtractionDetails', async () => {
    const evt = {
      id: 'evt-study-out',
      type: EventualityType.STUDY,
      status: EventualityStatus.SCHEDULED,
      contractPersonId: 'cp-1',
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 0,
    } as Eventuality;

    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(ContractPerson, {
      findOne: vi.fn().mockResolvedValue({
        id: 'cp-1',
        affiliationDate: new Date('2025-01-01'),
        plan: { id: 'plan-1', name: 'Oro' },
        contract: { id: 'c-1', affiliationDate: new Date('2025-01-01') },
      }),
    });
    repos.set(MedicalService, {
      findOne: vi.fn().mockResolvedValue({
        id: 'srv-out',
        name: 'Resonancia Excluida',
        categoryId: 'cat-img',
      }),
    });
    repos.set(PlanService, { findOne: vi.fn().mockResolvedValue(null) });
    repos.set(ContractPersonExclusion, { find: vi.fn().mockResolvedValue([]) });
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
    });

    await expect(
      service.updateExtractionDetails('evt-study-out', {
        items: [
          {
            itemName: 'Resonancia Excluida',
            quantity: 1,
            unitCost: 120,
            category: ConsumptionCategory.SERVICIO,
            medicalServiceId: 'srv-out',
          },
        ],
      }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('preserves existing SIRCA_INVENTORY rows intact in updateExtractionDetails and includes their active amounts in totals', async () => {
    const evt = {
      id: 'evt-sirca-1',
      type: EventualityType.EMERGENCY,
      status: EventualityStatus.CLINIC_PROCESS,
      appliedFactor: 2.0,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 40,
    } as Eventuality;

    const sircaRow = {
      id: 'eed-sirca-1',
      eventualityId: 'evt-sirca-1',
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      category: ConsumptionCategory.MEDICAMENTO,
      itemName: 'Amoxicilina 500mg',
      quantity: 2,
      unitCost: 10,
      totalCost: 20,
      calculatedSalePrice: 40,
      status: ExtractionStatus.ADDED,
      inventoryVariantId: 'var-1',
      inventoryMovementId: 'mov-1',
    } as EventualityExtractionDetail;

    const manualRow = {
      id: 'eed-manual-1',
      eventualityId: 'evt-sirca-1',
      sourceType: ExtractionSourceType.MANUAL,
      category: ConsumptionCategory.SERVICIO,
      itemName: 'Consulta',
      quantity: 1,
      unitCost: 15,
      totalCost: 15,
      calculatedSalePrice: 30,
      status: ExtractionStatus.ADDED,
    } as EventualityExtractionDetail;

    const deleteMock = vi.fn().mockResolvedValue({ affected: 1 });
    repos.set(Eventuality, {
      findOne: vi.fn().mockResolvedValue(evt),
      save: vi.fn(async (d) => d),
    });
    repos.set(EventualityExtractionDetail, {
      find: vi.fn().mockResolvedValue([sircaRow, manualRow]),
      delete: deleteMock,
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    });

    const updated = await service.updateExtractionDetails('evt-sirca-1', {
      items: [
        {
          id: 'eed-sirca-1',
          itemName: 'Intento de sobrescritura',
          quantity: 99,
          unitCost: 1,
          category: ConsumptionCategory.MEDICAMENTO,
        },
        {
          id: 'eed-manual-1',
          itemName: 'Consulta Actualizada',
          quantity: 1,
          unitCost: 25,
          category: ConsumptionCategory.SERVICIO,
        },
      ],
    });

    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(updated.totalCost).toBe(45); // 20 (SIRCA) + 25 (MANUAL)
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).toHaveBeenCalledWith(
      'period-1',
      40,
      90, // 40 (SIRCA) + 25*2 (MANUAL)
      expect.anything(),
    );
    expect(updated.extractionDetails).toHaveLength(2);
    expect(updated.extractionDetails![0]).toMatchObject({
      id: 'eed-sirca-1',
      sourceType: ExtractionSourceType.SIRCA_INVENTORY,
      quantity: 2,
      totalCost: 20,
    });
  });
});
