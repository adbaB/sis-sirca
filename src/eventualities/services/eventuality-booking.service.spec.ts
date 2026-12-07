import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { EventualityBookingService } from './eventuality-booking.service';
import { EventualityConsultationService } from './eventuality-consultation.service';
import { EventualityStudyService } from './eventuality-study.service';

describe('EventualityBookingService', () => {
  let service: EventualityBookingService;
  let mockQueryRunner: {
    connect: ReturnType<typeof vi.fn>;
    startTransaction: ReturnType<typeof vi.fn>;
    commitTransaction: ReturnType<typeof vi.fn>;
    rollbackTransaction: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
    isTransactionActive: boolean;
    manager: Record<string, unknown>;
  };
  let mockConsultationService: { scheduleConsultation: ReturnType<typeof vi.fn> };
  let mockStudyService: { createStudyLinkedToConsultation: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockQueryRunner = {
      connect: vi.fn().mockResolvedValue(undefined),
      startTransaction: vi.fn().mockImplementation(async () => {
        mockQueryRunner.isTransactionActive = true;
      }),
      commitTransaction: vi.fn().mockImplementation(async () => {
        mockQueryRunner.isTransactionActive = false;
      }),
      rollbackTransaction: vi.fn().mockImplementation(async () => {
        mockQueryRunner.isTransactionActive = false;
      }),
      release: vi.fn().mockResolvedValue(undefined),
      isTransactionActive: false,
      manager: {},
    };
    const mockDataSource = {
      createQueryRunner: vi.fn().mockReturnValue(mockQueryRunner),
    } as unknown as DataSource;

    mockConsultationService = { scheduleConsultation: vi.fn() };
    mockStudyService = { createStudyLinkedToConsultation: vi.fn() };

    service = new EventualityBookingService(
      mockDataSource,
      mockConsultationService as unknown as EventualityConsultationService,
      mockStudyService as unknown as EventualityStudyService,
    );
  });

  it('Solo Cita returns consultation without creating a linked STUDY eventuality', async () => {
    const consultation = {
      id: 'cons-1',
      type: EventualityType.CONSULTATION,
    } as Eventuality;
    mockConsultationService.scheduleConsultation.mockResolvedValue(consultation);

    const dto = {
      personId: 'p-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      scheduledAt: '2026-12-05T09:00:00-04:00',
    };
    const result = await service.scheduleConsultationWithOptionalStudies(dto);

    expect(result).toBe(consultation);
    expect(result.childEventualities).toBeUndefined();
    expect(mockConsultationService.scheduleConsultation).toHaveBeenCalledWith(dto);
    expect(mockStudyService.createStudyLinkedToConsultation).not.toHaveBeenCalled();
    expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('Cita + Estudios creates CONSULTATION and linked child STUDY inside one @Transactional() and attaches childEventualities', async () => {
    const consultation = {
      id: 'cons-1',
      type: EventualityType.CONSULTATION,
    } as Eventuality;
    const childStudy = {
      id: 'study-1',
      type: EventualityType.STUDY,
      parentEventualityId: 'cons-1',
    } as Eventuality;
    mockConsultationService.scheduleConsultation.mockResolvedValue(consultation);
    mockStudyService.createStudyLinkedToConsultation.mockResolvedValue(childStudy);

    const result = await service.scheduleConsultationWithOptionalStudies({
      personId: 'p-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      scheduledAt: '2026-12-05T09:00:00-04:00',
      studyMedicalServiceIds: ['srv-lab', 'srv-eco'],
      studyServiceRequestIds: ['req-1'],
      studyClinicName: 'Laboratorio Central',
      studyNotes: 'Ayuno 8h',
    });

    expect(mockStudyService.createStudyLinkedToConsultation).toHaveBeenCalledWith({
      personId: 'p-1',
      contractPersonId: 'cp-1',
      parentEventualityId: 'cons-1',
      medicalServiceIds: ['srv-lab', 'srv-eco'],
      serviceRequestIds: ['req-1'],
      clinicName: 'Laboratorio Central',
      notes: 'Ayuno 8h',
      admissionDate: '2026-12-05T09:00:00-04:00',
      overrideFrequencyLimit: undefined,
      frequencyOverrideReason: undefined,
    });
    expect(result.childEventualities).toEqual([childStudy]);
    expect(mockQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mockQueryRunner.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('rolls back entire transaction when linked STUDY creation fails', async () => {
    mockConsultationService.scheduleConsultation.mockResolvedValue({
      id: 'cons-1',
      type: EventualityType.CONSULTATION,
    });
    mockStudyService.createStudyLinkedToConsultation.mockRejectedValue(
      new InvalidDomainOperationException('Saldo insuficiente'),
    );

    await expect(
      service.scheduleConsultationWithOptionalStudies({
        personId: 'p-1',
        contractPersonId: 'cp-1',
        doctorId: 'doc-1',
        scheduledAt: '2026-12-05T09:00:00-04:00',
        studyMedicalServiceIds: ['srv-out'],
      }),
    ).rejects.toThrow(InvalidDomainOperationException);

    expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
  });
});
