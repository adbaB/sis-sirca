import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { TreatmentApplicationOrderStatus } from '../../nursing/entities/treatment-application-order.entity';
import {
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { InterconsultationStatus } from '../entities/eventuality-interconsultation.entity';
import { ServiceRequestStatus } from '../entities/eventuality-service-request.entity';
import { EventualityStatus } from '../enums/eventuality.enum';
import { EventualityCancellationService } from './eventuality-cancellation.service';

interface MockRepo {
  findOne: ReturnType<typeof vi.fn>;
  find: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
}

describe('EventualityCancellationService', () => {
  let service: EventualityCancellationService;
  let getMockRepo: (entity: { name?: string } | string) => MockRepo;
  let mockDataSource: Partial<DataSource>;
  let mockCoveragePeriodService: {
    updateLockedCoverageAmount: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    const repoMap = new Map<string, MockRepo>();
    getMockRepo = (entity: { name?: string } | string): MockRepo => {
      const key = typeof entity === 'string' ? entity : entity.name || 'Unknown';
      if (!repoMap.has(key)) {
        repoMap.set(key, {
          findOne: vi.fn(),
          find: vi.fn().mockResolvedValue([]),
          save: vi.fn(async (x: unknown) => x),
        });
      }
      return repoMap.get(key)!;
    };

    const mockManager = {
      getRepository: vi.fn((entity: { name?: string } | string) => getMockRepo(entity)),
    };

    mockDataSource = {
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn(),
        startTransaction: vi.fn(),
        commitTransaction: vi.fn(),
        rollbackTransaction: vi.fn(),
        release: vi.fn(),
        manager: mockManager,
      }),
      getRepository: mockManager.getRepository as unknown as DataSource['getRepository'],
    };

    mockCoveragePeriodService = {
      updateLockedCoverageAmount: vi.fn().mockResolvedValue(undefined),
    };

    service = new EventualityCancellationService(
      mockDataSource as DataSource,
      mockCoveragePeriodService as unknown as CoveragePeriodService,
    );
  });

  it('anula eventualidad en CLINIC_PROCESS, libera reserva y cancela órdenes/solicitudes/interconsultas abiertas', async () => {
    const mockEvt = {
      id: 'evt-1',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'cov-1',
      reservedCoverageAmount: 150,
      totalCoverageDeducted: 0,
    };
    const pendingOrder = {
      id: 'ord-1',
      status: TreatmentApplicationOrderStatus.PENDING,
      nursingNotes: null,
    };
    const pendingReq = {
      id: 'req-1',
      status: ServiceRequestStatus.PENDING,
    };
    const openIc = {
      id: 'ic-1',
      status: InterconsultationStatus.IN_PROGRESS,
    };

    getMockRepo('Eventuality').findOne.mockResolvedValue(mockEvt);
    getMockRepo('TreatmentApplicationOrder').find.mockResolvedValue([pendingOrder]);
    getMockRepo('EventualityExtractionDetail').find.mockResolvedValue([]);
    getMockRepo('EventualityServiceRequest').find.mockResolvedValue([pendingReq]);
    getMockRepo('EventualityInterconsultation').find.mockResolvedValue([openIc]);

    const result = await service.cancelEventuality(
      'evt-1',
      { reason: 'Paciente retirado por solicitud familiar' },
      'user-1',
    );

    expect(result.status).toBe(EventualityStatus.CANCELLED);
    expect(result.rejectionReason).toBe('Paciente retirado por solicitud familiar');
    expect(result.reservedCoverageAmount).toBe(0);
    expect(result.closedAt).toBeInstanceOf(Date);
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).toHaveBeenCalledWith(
      'cov-1',
      150,
      0,
      expect.anything(),
    );
    expect(pendingOrder.status).toBe(TreatmentApplicationOrderStatus.CANCELLED);
    expect(pendingReq.status).toBe(ServiceRequestStatus.CANCELLED);
    expect(openIc.status).toBe(InterconsultationStatus.CANCELLED);
  });

  it('omite updateLockedCoverageAmount si reservedCoverageAmount es 0', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-2',
      status: EventualityStatus.DOCTOR_QUEUE,
      coveragePeriodId: 'cov-2',
      reservedCoverageAmount: 0,
      totalCoverageDeducted: 0,
    });

    const result = await service.cancelEventuality('evt-2', { reason: 'Error de registro' });

    expect(result.status).toBe(EventualityStatus.CANCELLED);
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).not.toHaveBeenCalled();
  });

  it('lanza EntityNotFoundException si la eventualidad no existe', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue(null);

    await expect(
      service.cancelEventuality('evt-missing', { reason: 'Registro inexistente' }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('rechaza anulación cuando el estado es WAITING_INVOICE o CLOSED', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-3',
      status: EventualityStatus.WAITING_INVOICE,
      coveragePeriodId: 'cov-3',
      reservedCoverageAmount: 80,
    });

    await expect(service.cancelEventuality('evt-3', { reason: 'Intento tardío' })).rejects.toThrow(
      InvalidDomainOperationException,
    );
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).not.toHaveBeenCalled();
    expect(getMockRepo('Eventuality').save).not.toHaveBeenCalled();
  });

  it('rechaza anulación cuando existe una orden de enfermería APPLIED', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-4',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'cov-4',
      reservedCoverageAmount: 40,
    });
    getMockRepo('TreatmentApplicationOrder').find.mockResolvedValue([
      { id: 'ord-applied', status: TreatmentApplicationOrderStatus.APPLIED },
    ]);

    await expect(
      service.cancelEventuality('evt-4', { reason: 'No procede atención' }),
    ).rejects.toThrow(InvalidDomainOperationException);
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).not.toHaveBeenCalled();
  });

  it('rechaza anulación cuando existen insumos SIRCA dispensados sin devolver', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-5',
      status: EventualityStatus.CLINIC_PROCESS,
      coveragePeriodId: 'cov-5',
      reservedCoverageAmount: 40,
    });
    getMockRepo('EventualityExtractionDetail').find.mockResolvedValue([
      {
        status: ExtractionStatus.ADDED,
        sourceType: ExtractionSourceType.SIRCA_INVENTORY,
        inventoryMovementId: 'mov-1',
        quantity: 3,
        returnedQuantity: 0,
      },
    ]);

    await expect(
      service.cancelEventuality('evt-5', { reason: 'Cambio de paciente' }),
    ).rejects.toThrow(InvalidDomainOperationException);
    expect(getMockRepo('Eventuality').save).not.toHaveBeenCalled();
  });
});
