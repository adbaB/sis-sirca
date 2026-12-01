import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventualityConsultationLifecycleService } from '../services/eventuality-consultation-lifecycle.service';
import { EventualityConsultationService } from '../services/eventuality-consultation.service';
import { EventualityConsultationController } from './eventuality-consultation.controller';

describe('EventualityConsultationController', () => {
  let controller: EventualityConsultationController;
  let consultationService: { scheduleConsultation: ReturnType<typeof vi.fn> };
  let lifecycleService: {
    rescheduleConsultation: ReturnType<typeof vi.fn>;
    cancelConsultation: ReturnType<typeof vi.fn>;
    getDoctorConsultationsCalendar: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    consultationService = { scheduleConsultation: vi.fn() };
    lifecycleService = {
      rescheduleConsultation: vi.fn(),
      cancelConsultation: vi.fn(),
      getDoctorConsultationsCalendar: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityConsultationController],
      providers: [
        { provide: EventualityConsultationService, useValue: consultationService },
        { provide: EventualityConsultationLifecycleService, useValue: lifecycleService },
      ],
    }).compile();

    controller = module.get<EventualityConsultationController>(EventualityConsultationController);
  });

  it('delegates scheduleConsultation to EventualityConsultationService', async () => {
    const dto = {
      personId: 'p-1',
      contractPersonId: 'cp-1',
      doctorId: 'doc-1',
      scheduledAt: '2026-11-30T08:00:00-04:00',
    };
    consultationService.scheduleConsultation.mockResolvedValue({ id: 'evt-1' });

    const res = await controller.scheduleConsultation(dto);

    expect(res).toEqual({ id: 'evt-1' });
    expect(consultationService.scheduleConsultation).toHaveBeenCalledWith(dto);
  });

  it('delegates reschedule, cancel and calendar to EventualityConsultationLifecycleService', async () => {
    const user = { userId: 'u-1', roleId: 'r-1' };
    lifecycleService.rescheduleConsultation.mockResolvedValue({ id: 'evt-1' });
    lifecycleService.cancelConsultation.mockResolvedValue({ id: 'evt-1', status: 'CANCELLED' });
    lifecycleService.getDoctorConsultationsCalendar.mockResolvedValue({ items: [] });

    await controller.rescheduleConsultation(user as never, 'evt-1', {
      scheduledAt: '2026-12-01T08:00:00-04:00',
    });
    expect(lifecycleService.rescheduleConsultation).toHaveBeenCalledWith(
      'evt-1',
      { scheduledAt: '2026-12-01T08:00:00-04:00' },
      'u-1',
    );

    await controller.cancelConsultation(user as never, 'evt-1', { reason: 'Motivo' });
    expect(lifecycleService.cancelConsultation).toHaveBeenCalledWith(
      'evt-1',
      { reason: 'Motivo' },
      'u-1',
    );

    await controller.getDoctorConsultationsCalendar(user as never, { doctorId: 'doc-1' });
    expect(lifecycleService.getDoctorConsultationsCalendar).toHaveBeenCalledWith('u-1', {
      doctorId: 'doc-1',
    });
  });
});
