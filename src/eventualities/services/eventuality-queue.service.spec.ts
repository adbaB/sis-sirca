import { EventEmitter2 } from '@nestjs/event-emitter';
import { firstValueFrom, take, toArray } from 'rxjs';
import { DataSource, EntityManager } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { EventualityStatus, EventualityType } from '../enums/eventuality.enum';
import { APS_QUEUE_UPDATED_EVENT, EventualityQueueService } from './eventuality-queue.service';

describe('EventualityQueueService', () => {
  let service: EventualityQueueService;
  let eventEmitter: EventEmitter2;
  let mockQueryBuilder: {
    select: ReturnType<typeof vi.fn>;
    leftJoin: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    andWhere: ReturnType<typeof vi.fn>;
    getRawMany: ReturnType<typeof vi.fn>;
    getMany: ReturnType<typeof vi.fn>;
  };
  let mockUserRepo: { findOne: ReturnType<typeof vi.fn> };
  let mockEventualityRepo: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let mockManager: {
    query: ReturnType<typeof vi.fn>;
    getRepository: ReturnType<typeof vi.fn>;
  };
  let mockDataSource: Partial<DataSource>;

  beforeEach(() => {
    eventEmitter = new EventEmitter2();
    mockQueryBuilder = {
      select: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([]),
      getMany: vi.fn().mockResolvedValue([]),
    };
    mockUserRepo = { findOne: vi.fn() };
    mockEventualityRepo = {
      findOne: vi.fn(),
      save: vi.fn(async (entity: Record<string, unknown>) => entity),
      createQueryBuilder: vi.fn().mockReturnValue(mockQueryBuilder),
    };

    mockManager = {
      query: vi.fn().mockResolvedValue([]),
      getRepository: vi.fn((entity: { name?: string }) => {
        if (entity?.name === 'User') return mockUserRepo;
        return mockEventualityRepo;
      }),
    };

    mockDataSource = {
      createQueryRunner: vi.fn().mockReturnValue({
        connect: vi.fn().mockResolvedValue(undefined),
        startTransaction: vi.fn().mockResolvedValue(undefined),
        commitTransaction: vi.fn().mockResolvedValue(undefined),
        rollbackTransaction: vi.fn().mockResolvedValue(undefined),
        release: vi.fn().mockResolvedValue(undefined),
        isTransactionActive: true,
        manager: mockManager,
      }),
      getRepository: mockManager.getRepository as unknown as DataSource['getRepository'],
    };

    service = new EventualityQueueService(mockDataSource as DataSource, eventEmitter);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  describe('assignDailyQueueNumber', () => {
    it('acquires pg_advisory_xact_lock for Caracas date and returns next sequential number', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([
        { queueNumber: 'A-001' },
        { queueNumber: 'A-007' },
        { queueNumber: 'A-003' },
      ]);

      const next = await service.assignDailyQueueNumber(
        mockManager as unknown as EntityManager,
        new Date('2026-11-29T15:00:00Z'),
      );

      expect(mockManager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', [
        'aps_queue:2026-11-29',
      ]);
      expect(next).toBe('A-008');
    });

    it('returns A-001 when there are no prior APS numbers on that day', async () => {
      mockQueryBuilder.getRawMany.mockResolvedValue([]);

      const next = await service.assignDailyQueueNumber(
        mockManager as unknown as EntityManager,
        new Date('2026-11-29T15:00:00Z'),
      );

      expect(next).toBe('A-001');
    });
  });

  describe('claimPatient', () => {
    it('assigns doctorId, sets calledAt, and emits aps.queue.updated post-commit', async () => {
      const emittedPayloads: unknown[] = [];
      eventEmitter.on(APS_QUEUE_UPDATED_EVENT, (payload) => emittedPayloads.push(payload));

      mockUserRepo.findOne.mockResolvedValue({
        id: 'user-doc-1',
        doctorId: 'doc-1',
        doctor: { id: 'doc-1', isMedicalAuditor: false, canAttendAps: true },
      });
      mockEventualityRepo.findOne.mockResolvedValue({
        id: 'evt-aps-1',
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
        queueNumber: 'A-004',
        doctorId: null,
        calledAt: null,
      });

      const saved = await service.claimPatient('evt-aps-1', 'user-doc-1');

      expect(saved.doctorId).toBe('doc-1');
      expect(saved.calledAt).toBeInstanceOf(Date);
      expect(emittedPayloads).toEqual([
        { action: 'CALLED', eventualityId: 'evt-aps-1', queueNumber: 'A-004' },
      ]);
    });

    it('rejects claimPatient when user is auditor or cannot attend APS or eventuality missing', async () => {
      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 'user-no-doc',
        doctorId: null,
        doctor: null,
      });
      await expect(service.claimPatient('evt-1', 'user-no-doc')).rejects.toThrow(
        InvalidDomainOperationException,
      );

      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 'user-auditor',
        doctorId: 'doc-a',
        doctor: { isMedicalAuditor: true, canAttendAps: true },
      });
      await expect(service.claimPatient('evt-1', 'user-auditor')).rejects.toThrow(
        UnauthorizedDomainException,
      );

      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 'user-no-aps',
        doctorId: 'doc-b',
        doctor: { isMedicalAuditor: false, canAttendAps: false },
      });
      await expect(service.claimPatient('evt-1', 'user-no-aps')).rejects.toThrow(
        UnauthorizedDomainException,
      );

      mockUserRepo.findOne.mockResolvedValueOnce({
        id: 'user-doc-1',
        doctorId: 'doc-1',
        doctor: { isMedicalAuditor: false, canAttendAps: true },
      });
      mockEventualityRepo.findOne.mockResolvedValueOnce(null);
      await expect(service.claimPatient('evt-missing', 'user-doc-1')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('rejects skipping #1 waiting patient in FIFO order and allows continuing already-called patient', async () => {
      mockUserRepo.findOne.mockResolvedValue({
        id: 'user-doc-1',
        doctorId: 'doc-1',
        doctor: { id: 'doc-1', isMedicalAuditor: false, canAttendAps: true },
      });

      const first = {
        id: 'evt-aps-1',
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
        queueNumber: 'A-001',
        doctorId: null,
        calledAt: null,
        admissionDate: new Date('2026-12-08T12:00:00Z'),
        createdAt: new Date('2026-12-08T12:00:00Z'),
      };
      const second = {
        id: 'evt-aps-2',
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
        queueNumber: 'A-002',
        doctorId: null,
        calledAt: null,
        admissionDate: new Date('2026-12-08T12:05:00Z'),
        createdAt: new Date('2026-12-08T12:05:00Z'),
      };

      mockEventualityRepo.findOne.mockResolvedValueOnce(second);
      mockQueryBuilder.getMany.mockResolvedValueOnce([first, second]);

      await expect(service.claimPatient('evt-aps-2', 'user-doc-1')).rejects.toThrow(
        InvalidDomainOperationException,
      );

      const alreadyCalled = {
        ...first,
        doctorId: 'doc-1',
        calledAt: new Date('2026-12-08T12:10:00Z'),
      };
      mockEventualityRepo.findOne.mockResolvedValueOnce(alreadyCalled);
      mockQueryBuilder.getMany.mockResolvedValueOnce([second]);

      const continued = await service.claimPatient('evt-aps-1', 'user-doc-1');
      expect(continued.id).toBe('evt-aps-1');
    });
  });

  describe('postponeQueuePatient', () => {
    it('updates queueSortAt, increments postponeCount, and emits aps.queue.updated for #1', async () => {
      const emittedPayloads: unknown[] = [];
      eventEmitter.on(APS_QUEUE_UPDATED_EVENT, (payload) => emittedPayloads.push(payload));

      mockUserRepo.findOne.mockResolvedValue({
        id: 'user-doc-1',
        doctorId: 'doc-1',
        doctor: { id: 'doc-1', isMedicalAuditor: false, canAttendAps: true },
      });

      const first = {
        id: 'evt-aps-1',
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
        queueNumber: 'A-001',
        doctorId: 'doc-1',
        calledAt: null,
        postponeCount: 0,
        admissionDate: new Date('2026-12-08T12:00:00Z'),
        createdAt: new Date('2026-12-08T12:00:00Z'),
      };

      mockEventualityRepo.findOne.mockResolvedValueOnce(first);
      mockQueryBuilder.getMany.mockResolvedValueOnce([first]);

      const saved = await service.postponeQueuePatient('evt-aps-1', 'user-doc-1', 'No respondió');

      expect(saved.queueSortAt).toBeInstanceOf(Date);
      expect(saved.postponeCount).toBe(1);
      expect(saved.doctorId).toBeNull();
      expect(emittedPayloads).toEqual([
        { action: 'UPDATED', eventualityId: 'evt-aps-1', queueNumber: 'A-001' },
      ]);
    });
  });

  describe('getQueueDisplaySnapshot & getQueueDisplayStream', () => {
    it('builds Zero-PHI snapshot from today Caracas APS rows', async () => {
      mockQueryBuilder.getMany.mockResolvedValue([
        {
          id: 'evt-1',
          queueNumber: 'A-001',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: new Date('2026-11-29T14:10:00Z'),
          admissionDate: new Date('2026-11-29T13:00:00Z'),
          createdAt: new Date('2026-11-29T13:00:00Z'),
          doctorId: 'doc-1',
          clinicName: 'Consultorio 1',
          person: { name: 'ANA MARÍA PÉREZ LÓPEZ' },
          doctor: { firstName: 'Carlos', lastName: 'Rojas' },
        },
        {
          id: 'evt-2',
          queueNumber: 'A-002',
          status: EventualityStatus.DOCTOR_QUEUE,
          calledAt: null,
          admissionDate: new Date('2026-11-29T13:15:00Z'),
          createdAt: new Date('2026-11-29T13:15:00Z'),
          doctorId: null,
          clinicName: 'Centro Médico SIRCA',
          person: { name: 'LUIS GÓMEZ' },
          doctor: null,
        },
      ]);

      const snapshot = await service.getQueueDisplaySnapshot();

      expect(snapshot.currentCalled).toHaveLength(1);
      expect(snapshot.currentCalled[0].patientShortName).toBe('Ana P.');
      expect(snapshot.nextUp).toHaveLength(1);
      expect(snapshot.nextUp[0].patientShortName).toBe('Luis G.');
    });

    it('streams initial snapshot, reactive updates, and 25s heartbeat', async () => {
      vi.useFakeTimers();
      mockQueryBuilder.getMany.mockResolvedValue([]);

      const eventsPromise = firstValueFrom(
        service.getQueueDisplayStream().pipe(take(3), toArray()),
      );

      // Allow initial startWith snapshot microtask to resolve, then emit queue update and advance 25s
      await vi.advanceTimersByTimeAsync(10);
      service.emitQueueUpdated({
        action: 'ENQUEUED',
        eventualityId: 'evt-x',
        queueNumber: 'A-009',
      });
      await vi.advanceTimersByTimeAsync(25_000);

      const events = await eventsPromise;
      expect(events).toHaveLength(3);
      expect(events[0].type).toBeUndefined();
      expect(events[1].type).toBeUndefined();
      expect(events[2].type).toBe('heartbeat');
    });
  });
});
