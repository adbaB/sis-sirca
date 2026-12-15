import { DateTime } from 'luxon';
import { DataSource, EntityManager } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContextStorage, type RequestContext } from '../../common/context/request-context';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { DoctorScheduleService } from '../../doctors/services/doctor-schedule.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { BookingChannel, BookingPool, PriorityTier } from '../enums/consultation-fairness.enum';
import { EventualityStatus } from '../enums/eventuality.enum';
import { ConsultationFairnessService } from './consultation-fairness.service';

describe('ConsultationFairnessService', () => {
  let service: ConsultationFairnessService;
  let mockCpRepo: { findOne: ReturnType<typeof vi.fn> };
  let mockEvtRepo: { find: ReturnType<typeof vi.fn> };
  let mockUserRepo: { findOne: ReturnType<typeof vi.fn> };
  let mockManager: {
    query: ReturnType<typeof vi.fn>;
    getRepository: ReturnType<typeof vi.fn>;
  };
  let mockDataSource: Partial<DataSource>;
  let mockSettingsService: Partial<SystemSettingsService>;
  let mockDoctorScheduleService: Partial<DoctorScheduleService>;

  const sampleDoctor = {
    id: 'doc-1',
    consultationDurationMinutes: 60,
    maxDailyConsultations: null,
    maxWeeklyConsultations: null,
    maxMonthlyConsultations: null,
    weeklySchedule: [
      { dayOfWeek: 1, enabled: true, startTime: '08:00', endTime: '12:00' },
      { dayOfWeek: 2, enabled: true, startTime: '08:00', endTime: '12:00' },
      { dayOfWeek: 3, enabled: true, startTime: '08:00', endTime: '12:00' },
      { dayOfWeek: 4, enabled: true, startTime: '08:00', endTime: '12:00' },
      { dayOfWeek: 5, enabled: true, startTime: '08:00', endTime: '12:00' },
    ],
  } as unknown as Doctor;

  beforeEach(() => {
    mockCpRepo = { findOne: vi.fn().mockResolvedValue({ id: 'cp-1' }) };
    mockEvtRepo = { find: vi.fn().mockResolvedValue([]) };
    mockUserRepo = { findOne: vi.fn() };
    mockManager = {
      query: vi.fn().mockResolvedValue([]),
      getRepository: vi.fn((entity: { name?: string }) => {
        if (entity?.name === 'ContractPerson') return mockCpRepo;
        if (entity?.name === 'User') return mockUserRepo;
        return mockEvtRepo;
      }),
    };
    mockDataSource = {
      manager: mockManager as unknown as DataSource['manager'],
    };
    mockSettingsService = {
      get: vi.fn().mockImplementation(async (_k: string, def?: string) => def ?? 'true'),
      getNumeric: vi.fn().mockImplementation(async (_k: string, def?: number) => def ?? 0),
    };
    mockDoctorScheduleService = {
      getDoctorAvailability: vi.fn(),
    };

    service = new ConsultationFairnessService(
      mockDataSource as DataSource,
      mockSettingsService as SystemSettingsService,
      mockDoctorScheduleService as DoctorScheduleService,
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('returns DEFAULT_SERVICE_PRICE_FACTOR from system settings', async () => {
    vi.mocked(mockSettingsService.getNumeric!).mockResolvedValueOnce(2.5);
    await expect(service.getDefaultServicePriceFactor()).resolves.toBe(2.5);
  });

  it('throws EntityNotFoundException in getFairnessStatus when ContractPerson does not exist', async () => {
    mockCpRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.getFairnessStatus('cp-404')).rejects.toThrow(EntityNotFoundException);
  });

  it('returns fairness status with PriorityTier and counters', async () => {
    const recentDate = DateTime.now()
      .setZone(CARACAS_ZONE)
      .startOf('month')
      .plus({ hours: 10 })
      .toJSDate();
    mockEvtRepo.find.mockResolvedValue([
      {
        id: 'e1',
        admissionDate: recentDate,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
      {
        id: 'e2',
        admissionDate: recentDate,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
    ]);

    const status = await service.getFairnessStatus('cp-1');

    expect(status.priorityTier).toBe(PriorityTier.MEDIUM);
    expect(status.count90d).toBe(2);
    expect(status.horizonDays).toBe(14);
    expect(status.canBookNow).toBe(false);
    expect(status.nextOpeningDate).toBeTruthy();
  });

  it('filters RESERVED pool slots in getEligibleAvailability for MEDIUM priority', async () => {
    const recentDate = DateTime.now().setZone(CARACAS_ZONE).minus({ days: 40 }).toJSDate();
    mockEvtRepo.find.mockResolvedValue([
      {
        id: 'e1',
        admissionDate: recentDate,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
      {
        id: 'e2',
        admissionDate: recentDate,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
    ]);

    const targetDt = DateTime.now().setZone(CARACAS_ZONE).plus({ days: 5 });
    const targetDate = targetDt.toFormat('yyyy-MM-dd');
    vi.mocked(mockDoctorScheduleService.getDoctorAvailability!).mockResolvedValue({
      consultationDurationMinutes: 60,
      quotas: {
        maxDaily: null,
        maxWeekly: null,
        maxMonthly: null,
        currentWeekBooked: 0,
        currentMonthBooked: 0,
      },
      days: [
        {
          date: targetDate,
          dayOfWeek: 1,
          enabled: true,
          bookedCount: 0,
          maxDaily: null,
          availableCount: 3,
          slots: [
            {
              startTime: '08:00',
              endTime: '09:00',
              isoDateTime: `${targetDate}T08:00:00.000-04:00`,
              status: 'AVAILABLE',
            },
            {
              startTime: '09:00',
              endTime: '10:00',
              isoDateTime: `${targetDate}T09:00:00.000-04:00`,
              status: 'AVAILABLE',
            },
            {
              startTime: '10:00',
              endTime: '11:00',
              isoDateTime: `${targetDate}T10:00:00.000-04:00`,
              status: 'BOOKED',
            },
            {
              startTime: '11:00',
              endTime: '12:00',
              isoDateTime: `${targetDate}T11:00:00.000-04:00`,
              status: 'AVAILABLE',
            },
          ],
        },
      ],
    });

    const availability = await service.getEligibleAvailability({
      doctorId: 'doc-1',
      contractPersonId: 'cp-1',
      startDate: targetDate,
      endDate: targetDate,
    });

    expect(availability.eligibleSlotsCount).toBe(2);
    expect(availability.days[0].slots[0].bookingPool).toBe(BookingPool.GENERAL);
    expect(availability.days[0].slots[0].eligible).toBe(true);
    expect(availability.days[0].slots[3].bookingPool).toBe(BookingPool.RESERVED);
    expect(availability.days[0].slots[3].eligible).toBe(false);
  });

  it('acquires pg_advisory_xact_lock on doctorId:date and assigns RESERVED pool for LOW priority', async () => {
    const mondayIn10Days = DateTime.now()
      .setZone(CARACAS_ZONE)
      .plus({ days: 10 })
      .set({ weekday: 1, hour: 11, minute: 0, second: 0, millisecond: 0 });
    const expectedDate = mondayIn10Days.toFormat('yyyy-MM-dd');

    const result = await service.acquireLockAndEvaluate(mockManager as unknown as EntityManager, {
      contractPersonId: 'cp-1',
      doctor: sampleDoctor,
      scheduledAt: mondayIn10Days.toISO()!,
      bookingChannel: BookingChannel.WHATSAPP,
    });

    expect(mockManager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `doc-1:${expectedDate}`,
    ]);
    expect(result.bookingPool).toBe(BookingPool.RESERVED);
    expect(result.priorityTier).toBe(PriorityTier.LOW);
  });

  it('rejects WHATSAPP override unconditionally and enforces permission on BACKOFFICE override', async () => {
    const slotIso = DateTime.now()
      .setZone(CARACAS_ZONE)
      .plus({ days: 3 })
      .set({ hour: 9, minute: 0 })
      .toISO()!;

    await expect(
      service.acquireLockAndEvaluate(mockManager as unknown as EntityManager, {
        contractPersonId: 'cp-1',
        doctor: sampleDoctor,
        scheduledAt: slotIso,
        bookingChannel: BookingChannel.WHATSAPP,
        overrideFairness: true,
        fairnessOverrideReason: 'Motivo de prueba suficiente',
      }),
    ).rejects.toThrow(InvalidDomainOperationException);

    mockUserRepo.findOne.mockResolvedValueOnce({
      id: 'user-1',
      role: { permissions: [{ name: 'create:eventualities' }] },
    });

    await requestContextStorage.run(
      { user: { userId: 'user-1', roleId: 'role-1' } } as RequestContext,
      async () => {
        await expect(
          service.acquireLockAndEvaluate(mockManager as unknown as EntityManager, {
            contractPersonId: 'cp-1',
            doctor: sampleDoctor,
            scheduledAt: slotIso,
            bookingChannel: BookingChannel.BACKOFFICE,
            overrideFairness: true,
            fairnessOverrideReason: 'Motivo administrativo autorizado por coordinación',
          }),
        ).rejects.toThrow(UnauthorizedDomainException);
      },
    );

    mockUserRepo.findOne.mockResolvedValueOnce({
      id: 'user-admin',
      role: { permissions: [{ name: 'consultations:override-fairness' }] },
    });

    await requestContextStorage.run(
      { user: { userId: 'user-admin', roleId: 'role-admin' } } as RequestContext,
      async () => {
        const res = await service.acquireLockAndEvaluate(mockManager as unknown as EntityManager, {
          contractPersonId: 'cp-1',
          doctor: sampleDoctor,
          scheduledAt: slotIso,
          bookingChannel: BookingChannel.BACKOFFICE,
          overrideFairness: true,
          fairnessOverrideReason: 'Motivo administrativo autorizado por coordinación',
        });
        expect(res.overrideApplied).toBe(true);
      },
    );
  });

  it('excludes excludeEventualityId when evaluating reschedule fairness without losing prior 90d tier', async () => {
    const priorClosed = DateTime.now().setZone(CARACAS_ZONE).minus({ days: 40 }).toJSDate();
    const priorClosed2 = DateTime.now().setZone(CARACAS_ZONE).minus({ days: 20 }).toJSDate();
    const futureScheduled = DateTime.now().setZone(CARACAS_ZONE).plus({ days: 4 }).toJSDate();

    mockEvtRepo.find.mockResolvedValue([
      {
        id: 'e-past-1',
        admissionDate: priorClosed,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
      {
        id: 'e-past-2',
        admissionDate: priorClosed2,
        status: EventualityStatus.CLOSED,
        isMedicalFollowUp: false,
      },
      {
        id: 'evt-current',
        admissionDate: futureScheduled,
        status: EventualityStatus.SCHEDULED,
        isMedicalFollowUp: false,
      },
    ]);

    const blockedWithoutExclude = await service.getFairnessStatus('cp-1');
    expect(blockedWithoutExclude.canBookNow).toBe(false);
    expect(blockedWithoutExclude.activeFutureCount).toBe(1);

    const allowedForReschedule = await service.getFairnessStatus('cp-1', 'evt-current');
    expect(allowedForReschedule.canBookNow).toBe(true);
    expect(allowedForReschedule.activeFutureCount).toBe(0);
    expect(allowedForReschedule.priorityTier).toBe(PriorityTier.MEDIUM);
    expect(allowedForReschedule.horizonDays).toBe(14);
  });
});
