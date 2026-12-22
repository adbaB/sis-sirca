import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import {
  Eventuality,
  EventualityStatus,
  EventualityType,
} from '../../eventualities/entities/eventuality.entity';
import { EventualityVitalSigns } from '../entities/eventuality-vital-signs.entity';
import { NursingVitalSignsService } from './nursing-vital-signs.service';

describe('NursingVitalSignsService', () => {
  let service: NursingVitalSignsService;
  let vitalSignsRepo: Record<string, ReturnType<typeof vi.fn>>;
  let eventualityRepo: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vitalSignsRepo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((data: Record<string, unknown>) => ({ id: 'vs-1', ...data })),
      save: vi.fn(async (entity: Record<string, unknown>) => ({
        id: 'vs-1',
        recordedAt: new Date('2026-12-22T15:00:00Z'),
        ...entity,
      })),
    };

    eventualityRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      createQueryBuilder: vi.fn(),
    };

    service = new NursingVitalSignsService(
      vitalSignsRepo as unknown as Repository<EventualityVitalSigns>,
      eventualityRepo as unknown as Repository<Eventuality>,
    );
  });

  it('creates a vital signs reading and computes BMI when weight and height are provided', async () => {
    eventualityRepo.findOne.mockResolvedValue({
      id: 'evt-aps-1',
      type: EventualityType.APS,
      status: EventualityStatus.DOCTOR_QUEUE,
    });
    vitalSignsRepo.findOne.mockResolvedValue({
      id: 'vs-1',
      eventualityId: 'evt-aps-1',
      recordedById: 'user-nurse-1',
      systolicBp: 120,
      diastolicBp: 80,
      heartRate: 74,
      weightKg: 70,
      heightCm: 175,
      bmi: 22.9,
      recordedAt: new Date('2026-12-22T15:00:00Z'),
      recordedBy: { id: 'user-nurse-1', email: 'enfermera@sirca.com', doctor: null },
    });

    const result = await service.create(
      {
        eventualityId: 'evt-aps-1',
        systolicBp: 120,
        diastolicBp: 80,
        heartRate: 74,
        weightKg: 70,
        heightCm: 175,
        notes: 'Paciente estable',
      },
      'user-nurse-1',
    );

    expect(vitalSignsRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        eventualityId: 'evt-aps-1',
        recordedById: 'user-nurse-1',
        systolicBp: 120,
        diastolicBp: 80,
        heartRate: 74,
        weightKg: 70,
        heightCm: 175,
        bmi: 22.9,
        notes: 'Paciente estable',
      }),
    );
    expect(result.bmi).toBe(22.9);
    expect(result.recordedByLabel).toBe('enfermera@sirca.com');
  });

  it('throws EntityNotFoundException when eventuality does not exist', async () => {
    eventualityRepo.findOne.mockResolvedValue(null);

    await expect(
      service.create({ eventualityId: 'missing-id', heartRate: 72 }, 'user-nurse-1'),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('throws InvalidDomainOperationException when no vital sign measurement is provided', async () => {
    eventualityRepo.findOne.mockResolvedValue({
      id: 'evt-aps-1',
      type: EventualityType.APS,
      status: EventualityStatus.DOCTOR_QUEUE,
    });

    await expect(
      service.create({ eventualityId: 'evt-aps-1', notes: 'Solo nota' }, 'user-nurse-1'),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('throws InvalidDomainOperationException when eventuality is a scheduled appointment (CONSULTATION)', async () => {
    eventualityRepo.findOne.mockResolvedValue({
      id: 'evt-cita-1',
      type: EventualityType.CONSULTATION,
      status: EventualityStatus.SCHEDULED,
    });

    await expect(
      service.create({ eventualityId: 'evt-cita-1', heartRate: 80 }, 'user-nurse-1'),
    ).rejects.toThrow(InvalidDomainOperationException);
  });

  it('returns chronological vital signs history for an eventuality', async () => {
    eventualityRepo.findOne.mockResolvedValue({ id: 'evt-aps-1' });
    vitalSignsRepo.find.mockResolvedValue([
      {
        id: 'vs-2',
        eventualityId: 'evt-aps-1',
        recordedById: 'user-nurse-1',
        systolicBp: 118,
        diastolicBp: 76,
        temperatureC: 36.7,
        recordedAt: new Date('2026-12-22T15:30:00Z'),
        recordedBy: { id: 'user-nurse-1', email: 'enf@sirca.com', doctor: null },
      },
      {
        id: 'vs-1',
        eventualityId: 'evt-aps-1',
        recordedById: 'user-nurse-1',
        systolicBp: 130,
        diastolicBp: 85,
        temperatureC: 37.5,
        recordedAt: new Date('2026-12-22T14:50:00Z'),
        recordedBy: { id: 'user-nurse-1', email: 'enf@sirca.com', doctor: null },
      },
    ]);

    const history = await service.findByEventuality('evt-aps-1');

    expect(history).toHaveLength(2);
    expect(history[0].id).toBe('vs-2');
    expect(history[1].id).toBe('vs-1');
  });

  it('getApsQueue returns APS patients in DOCTOR_QUEUE and assigned to doctors (excluding CONSULTATION/SCHEDULED)', async () => {
    const qbMock = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([
        {
          id: 'evt-1',
          claimNumber: 'SIN-2026-0001',
          queueNumber: 'A-001',
          status: EventualityStatus.DOCTOR_QUEUE,
          admissionDate: new Date('2026-12-22T14:00:00Z'),
          createdAt: new Date('2026-12-22T14:00:00Z'),
          calledAt: null,
          doctorId: null,
          doctor: null,
          person: {
            id: 'p-1',
            name: 'María Pérez',
            typeIdentityCard: 'V',
            identityCard: '12345678',
          },
        },
        {
          id: 'evt-2',
          claimNumber: 'SIN-2026-0002',
          queueNumber: 'A-002',
          status: EventualityStatus.DOCTOR_QUEUE,
          admissionDate: new Date('2026-12-22T14:15:00Z'),
          createdAt: new Date('2026-12-22T14:15:00Z'),
          calledAt: new Date('2026-12-22T14:20:00Z'),
          doctorId: 'doc-1',
          doctor: {
            id: 'doc-1',
            firstName: 'Carlos',
            lastName: 'Gómez',
            specialty: 'Medicina General',
          },
          person: {
            id: 'p-2',
            name: 'Juan López',
            typeIdentityCard: 'V',
            identityCard: '87654321',
          },
        },
      ]),
    };
    eventualityRepo.createQueryBuilder.mockReturnValue(qbMock);
    vitalSignsRepo.find.mockResolvedValue([
      {
        id: 'vs-10',
        eventualityId: 'evt-2',
        recordedById: 'user-nurse-1',
        systolicBp: 125,
        diastolicBp: 80,
        heartRate: 78,
        recordedAt: new Date('2026-12-22T14:18:00Z'),
        recordedBy: { id: 'user-nurse-1', email: 'enf@sirca.com', doctor: null },
      },
    ]);

    const queue = await service.getApsQueue({});

    expect(queue).toHaveLength(2);
    expect(queue[0].doctorName).toBeNull();
    expect(queue[0].readingsCount).toBe(0);
    expect(queue[0].latestVitalSigns).toBeNull();
    expect(queue[1].doctorName).toBe('Carlos Gómez');
    expect(queue[1].readingsCount).toBe(1);
    expect(queue[1].latestVitalSigns?.systolicBp).toBe(125);
  });
});
