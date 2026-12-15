import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { Eventuality } from '../../../eventualities/entities/eventuality.entity';
import { EventualityStatus } from '../../../eventualities/enums/eventuality.enum';
import { PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { FetchConsultationDatesHandler } from './fetchConsultationDates.handler';

describe('FetchConsultationDatesHandler', () => {
  const createHandler = () => {
    const doctorRepo = { findOne: vi.fn() } as unknown as Repository<Doctor>;
    const eventualityRepo = { findOne: vi.fn() } as unknown as Repository<Eventuality>;
    const fairnessService = {
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        maxBookingDate: '2099-12-30',
        canBookNow: true,
        blockedReason: null,
        nextOpeningDate: null,
      }),
      getEligibleAvailability: vi.fn(),
    } as unknown as ConsultationFairnessService;

    return {
      handler: new FetchConsultationDatesHandler(doctorRepo, eventualityRepo, fairnessService),
      doctorRepo,
      eventualityRepo,
      fairnessService,
    };
  };

  it('retorna unavailable_dates y rango permitido para CalendarPicker v7.3', async () => {
    const { handler, doctorRepo, fairnessService } = createHandler();
    vi.mocked(doctorRepo.findOne).mockResolvedValue({
      id: 'doc-1',
      firstName: 'Ana',
      lastName: 'Suárez',
      specialty: 'Pediatría',
      isActive: true,
      isMedicalAuditor: false,
      canScheduleConsultations: true,
    } as Doctor);
    vi.mocked(fairnessService.getEligibleAvailability).mockResolvedValue({
      doctorId: 'doc-1',
      contractPersonId: 'cp-1',
      consultationDurationMinutes: 30,
      fairnessStatus: {} as never,
      eligibleSlotsCount: 2,
      nextOpeningDate: null,
      days: [
        {
          date: '2099-12-01',
          dayOfWeek: 2,
          enabled: false,
          withinHorizon: true,
          eligibleCount: 0,
          slots: [],
        },
        {
          date: '2099-12-02',
          dayOfWeek: 3,
          enabled: true,
          withinHorizon: true,
          eligibleCount: 2,
          slots: [],
        },
      ],
    });

    const res = await handler.handle({
      flow_mode: 'book',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
    });

    expect(res.screen).toBe('SCREEN_CONSULTATION_DATE');
    expect(res.data.has_available_dates).toBe(true);
    expect(res.data.unavailable_dates).toEqual(['2099-12-01']);
  });

  it('bloquea en SCREEN_CONSULTATION_MANAGE_EXISTING si faltan menos de 24h al intentar reagendar', async () => {
    const { handler, eventualityRepo } = createHandler();
    vi.mocked(eventualityRepo.findOne).mockResolvedValue({
      id: 'evt-1',
      claimNumber: '2026000901',
      contractPersonId: 'cp-1',
      personId: 'p-1',
      doctorId: 'doc-1',
      status: EventualityStatus.SCHEDULED,
      admissionDate: new Date(Date.now() + 8 * 60 * 60 * 1000),
      person: { name: 'Ana' },
      doctor: { firstName: 'Ana', lastName: 'Suárez', specialty: 'Pediatría' },
    } as unknown as Eventuality);

    const res = await handler.handle({
      flow_mode: 'reschedule',
      eventuality_id: 'evt-1',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
    });

    expect(res.screen).toBe('SCREEN_CONSULTATION_MANAGE_EXISTING');
    expect(res.data.can_reschedule).toBe(false);
    expect(String(res.data.status_notice)).toContain('24 horas');
  });

  it('pasa excludeEventualityId al reagendar una cita válida (>= 24h)', async () => {
    const { handler, doctorRepo, eventualityRepo, fairnessService } = createHandler();
    vi.mocked(eventualityRepo.findOne).mockResolvedValue({
      id: 'evt-1',
      contractPersonId: 'cp-1',
      status: EventualityStatus.SCHEDULED,
      admissionDate: new Date(Date.now() + 72 * 60 * 60 * 1000),
    } as unknown as Eventuality);
    vi.mocked(doctorRepo.findOne).mockResolvedValue({
      id: 'doc-1',
      firstName: 'Ana',
      lastName: 'Suárez',
      specialty: 'Pediatría',
      isActive: true,
      isMedicalAuditor: false,
      canScheduleConsultations: true,
    } as Doctor);
    vi.mocked(fairnessService.getEligibleAvailability).mockResolvedValue({
      doctorId: 'doc-1',
      contractPersonId: 'cp-1',
      consultationDurationMinutes: 30,
      fairnessStatus: {} as never,
      eligibleSlotsCount: 1,
      nextOpeningDate: null,
      days: [],
    });

    const res = await handler.handle({
      flow_mode: 'reschedule',
      eventuality_id: 'evt-1',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
    });

    expect(fairnessService.getFairnessStatus).toHaveBeenCalledWith('cp-1', 'evt-1');
    expect(fairnessService.getEligibleAvailability).toHaveBeenCalledWith(
      expect.objectContaining({ excludeEventualityId: 'evt-1' }),
    );
    expect(res.screen).toBe('SCREEN_CONSULTATION_DATE');
    expect(res.data.flow_mode).toBe('reschedule');
  });
});
