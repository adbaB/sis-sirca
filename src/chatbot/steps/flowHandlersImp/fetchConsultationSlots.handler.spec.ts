import { describe, expect, it, vi } from 'vitest';
import { Repository } from 'typeorm';
import { Doctor } from '../../../doctors/entities/doctor.entity';
import { BookingPool, PriorityTier } from '../../../eventualities/enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../../../eventualities/services/consultation-fairness.service';
import { FetchConsultationSlotsHandler } from './fetchConsultationSlots.handler';

describe('FetchConsultationSlotsHandler', () => {
  const createHandler = () => {
    const doctorRepo = { findOne: vi.fn() } as unknown as Repository<Doctor>;
    const fairnessService = {
      getEligibleAvailability: vi.fn(),
      getFairnessStatus: vi.fn().mockResolvedValue({
        priorityTier: PriorityTier.LOW,
        horizonDays: 30,
        maxBookingDate: '2099-12-30',
        canBookNow: true,
      }),
    } as unknown as ConsultationFairnessService;

    return {
      handler: new FetchConsultationSlotsHandler(doctorRepo, fairnessService),
      doctorRepo,
      fairnessService,
    };
  };

  it('retorna slots elegibles para el afiliado usando ConsultationFairnessService', async () => {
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
      eligibleSlotsCount: 1,
      nextOpeningDate: null,
      days: [
        {
          date: '2026-12-02',
          dayOfWeek: 3,
          enabled: true,
          withinHorizon: true,
          eligibleCount: 1,
          slots: [
            {
              startTime: '08:00',
              endTime: '08:30',
              isoDateTime: '2026-12-02T08:00:00-04:00',
              status: 'AVAILABLE',
              bookingPool: BookingPool.GENERAL,
              eligible: true,
            },
            {
              startTime: '11:00',
              endTime: '11:30',
              isoDateTime: '2026-12-02T11:00:00-04:00',
              status: 'AVAILABLE',
              bookingPool: BookingPool.RESERVED,
              eligible: false,
            },
          ],
        },
      ],
    });

    const res = await handler.handle({
      flow_mode: 'book',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
      consultation_date: '2026-12-02',
    });

    expect(res.screen).toBe('SCREEN_CONSULTATION_SLOT_CONFIRM');
    expect(res.data.submit_label).toBe('Confirmar cita');
    expect(res.data.slots).toEqual([
      {
        id: '2026-12-02T08:00:00-04:00',
        title: '08:00 - 08:30',
        description: 'Cupo General',
      },
    ]);
  });

  it('regresa a SCREEN_CONSULTATION_DATE con error si ya no quedan cupos elegibles ese día', async () => {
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
      eligibleSlotsCount: 0,
      nextOpeningDate: '2026-12-05',
      days: [
        {
          date: '2026-12-02',
          dayOfWeek: 3,
          enabled: true,
          withinHorizon: true,
          eligibleCount: 0,
          slots: [],
        },
      ],
    });

    const res = await handler.handle({
      flow_mode: 'reschedule',
      eventuality_id: 'evt-1',
      contract_person_id: 'cp-1',
      person_id: 'p-1',
      doctor_id: 'doc-1',
      consultation_date: '2026-12-02',
    });

    expect(res.screen).toBe('SCREEN_CONSULTATION_DATE');
    expect(res.data.has_error).toBe(true);
    expect(String(res.data.error_text)).toContain('2026-12-02');
  });
});
