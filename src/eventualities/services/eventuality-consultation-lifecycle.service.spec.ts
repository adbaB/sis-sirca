import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { DoctorScheduleService } from '../../doctors/services/doctor-schedule.service';
import { BookingChannel, BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';
import { ConsultationFairnessService } from './consultation-fairness.service';
import { EventualityConsultationLifecycleService } from './eventuality-consultation-lifecycle.service';

interface MockRepo {
  findOne: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
}

describe('EventualityConsultationLifecycleService', () => {
  let service: EventualityConsultationLifecycleService;
  let getMockRepo: (entity: { name?: string } | string) => MockRepo;
  let mockDataSource: Partial<DataSource>;
  let mockCoveragePeriodService: Partial<CoveragePeriodService>;
  let mockDoctorScheduleService: Partial<DoctorScheduleService>;
  let mockFairnessService: Partial<ConsultationFairnessService>;

  beforeEach(() => {
    const repoMap = new Map<string, MockRepo>();
    getMockRepo = (entity: { name?: string } | string): MockRepo => {
      const key = typeof entity === 'string' ? entity : entity.name || 'Unknown';
      if (!repoMap.has(key)) {
        repoMap.set(key, {
          findOne: vi.fn(),
          save: vi.fn(async (x: Record<string, unknown>) => x),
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

    mockDoctorScheduleService = {
      validateSlotForDoctor: vi.fn().mockResolvedValue({
        valid: true,
        normalizedIsoDateTime: '2026-11-20T09:00:00.000-04:00',
        date: '2026-11-20',
        startTime: '09:00',
      }),
    };

    mockFairnessService = {
      acquireLockAndEvaluate: vi.fn().mockResolvedValue({
        allowed: true,
        nextOpeningDate: null,
        priorityTier: PriorityTier.LOW,
        bookingPool: BookingPool.GENERAL,
        overrideApplied: false,
        bookingChannel: BookingChannel.WHATSAPP,
        isMedicalFollowUp: false,
      }),
    };

    service = new EventualityConsultationLifecycleService(
      mockDataSource as DataSource,
      mockCoveragePeriodService as CoveragePeriodService,
      mockDoctorScheduleService as DoctorScheduleService,
      mockFairnessService as ConsultationFairnessService,
    );
  });

  it('cancels a SCHEDULED consultation and releases locked coverage', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-1',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
      coveragePeriodId: 'period-1',
      reservedCoverageAmount: 40,
      totalCoverageDeducted: 40,
      notes: 'Consulta inicial',
    });

    const cancelled = await service.cancelConsultation('evt-1', {
      reason: 'Paciente reprogramó viaje',
    });

    expect(cancelled.status).toBe(EventualityStatus.CANCELLED);
    expect(cancelled.reservedCoverageAmount).toBe(0);
    expect(mockCoveragePeriodService.updateLockedCoverageAmount).toHaveBeenCalledWith(
      'period-1',
      40,
      0,
      expect.anything(),
    );
  });

  it('reschedules a SCHEDULED consultation and syncs medical report date/time', async () => {
    const report = {
      id: 'rep-1',
      reportDate: '2026-11-16',
      reportTime: '08:00',
      doctorId: 'doc-1',
    };
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-1',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
      doctorId: 'doc-1',
      admissionDate: new Date('2026-11-16T12:00:00Z'),
    });
    getMockRepo('Doctor').findOne.mockResolvedValue({
      id: 'doc-2',
      isActive: true,
      isMedicalAuditor: false,
      canScheduleConsultations: true,
    });
    getMockRepo('EventualityMedicalReport').findOne.mockResolvedValue(report);

    const updated = await service.rescheduleConsultation('evt-1', {
      doctorId: 'doc-2',
      scheduledAt: '2026-11-20T09:00:00-04:00',
      notes: 'Reprogramada por solicitud',
    });

    expect(updated.doctorId).toBe('doc-2');
    expect(report.reportDate).toBe('2026-11-20');
    expect(report.reportTime).toBe('09:00');
  });

  it('rejects Medical Auditor trying to cancel a consultation', async () => {
    getMockRepo('User').findOne.mockResolvedValue({
      id: 'user-auditor',
      doctor: { isMedicalAuditor: true },
      role: { permissions: [{ name: 'audit:medical' }] },
    });

    await expect(
      service.cancelConsultation('evt-1', { reason: 'Cancelado por auditor' }, 'user-auditor'),
    ).rejects.toThrow(
      'El perfil de Médico Auditor es de solo lectura y no permite reprogramar ni cancelar citas.',
    );
  });

  it('throws UnauthorizedDomainException when Medico Consultas tries to cancel another doctor consultation', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-other',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
      doctorId: 'doc-2',
    });
    getMockRepo('User').findOne.mockResolvedValue({
      id: 'user-doc-1',
      doctorId: 'doc-1',
      doctor: { isMedicalAuditor: false },
      role: { permissions: [{ name: 'attend:consultations' }] },
    });

    await expect(
      service.cancelConsultation('evt-other', { reason: 'Otro médico' }, 'user-doc-1'),
    ).rejects.toThrow(UnauthorizedDomainException);
  });

  it('rejects rescheduling when consultation is not SCHEDULED', async () => {
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-closed',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.CLOSED,
    });

    await expect(
      service.rescheduleConsultation('evt-closed', { scheduledAt: '2026-11-20T09:00:00-04:00' }),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('enforces 24h window, anti-IDOR, and fairness when rescheduling via WhatsApp options', async () => {
    const in10Hours = new Date(Date.now() + 10 * 60 * 60 * 1000);
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-wa-1',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      admissionDate: in10Hours,
      person: { id: 'p-1', name: 'Ana' },
    });

    await expect(
      service.rescheduleConsultation(
        'evt-wa-1',
        { scheduledAt: '2026-12-20T09:00:00-04:00' },
        undefined,
        {
          bookingChannel: BookingChannel.WHATSAPP,
          minHoursBefore: 24,
          enforceFairness: true,
          expectedContractPersonId: 'cp-other',
        },
      ),
    ).rejects.toThrow('no corresponde al afiliado');

    await expect(
      service.rescheduleConsultation(
        'evt-wa-1',
        { scheduledAt: '2026-12-20T09:00:00-04:00' },
        undefined,
        {
          bookingChannel: BookingChannel.WHATSAPP,
          minHoursBefore: 24,
          enforceFairness: true,
          expectedContractPersonId: 'cp-1',
        },
      ),
    ).rejects.toThrow('24 horas');

    const in48Hours = new Date(Date.now() + 48 * 60 * 60 * 1000);
    getMockRepo('Eventuality').findOne.mockResolvedValue({
      id: 'evt-wa-1',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      admissionDate: in48Hours,
      person: { id: 'p-1', name: 'Ana' },
    });
    getMockRepo('Doctor').findOne.mockResolvedValue({
      id: 'doc-1',
      firstName: 'Luis',
      lastName: 'Pérez',
      specialty: 'Medicina General',
      isActive: true,
      isMedicalAuditor: false,
      canScheduleConsultations: true,
    });

    const updated = await service.rescheduleConsultation(
      'evt-wa-1',
      { scheduledAt: '2026-12-20T09:00:00-04:00' },
      undefined,
      {
        bookingChannel: BookingChannel.WHATSAPP,
        minHoursBefore: 24,
        enforceFairness: true,
        expectedContractPersonId: 'cp-1',
      },
    );

    expect(mockFairnessService.acquireLockAndEvaluate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        contractPersonId: 'cp-1',
        excludeEventualityId: 'evt-wa-1',
        bookingChannel: BookingChannel.WHATSAPP,
      }),
    );
    expect(updated.doctor?.firstName).toBe('Luis');
  });
});
