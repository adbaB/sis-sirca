import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { PriorityTier } from '../enums/consultation-fairness.enum';
import { ConsultationFairnessService } from '../services/consultation-fairness.service';
import { EventualityConsultationFairnessController } from './eventuality-consultation-fairness.controller';

describe('EventualityConsultationFairnessController', () => {
  let controller: EventualityConsultationFairnessController;
  let fairnessService: {
    getFairnessStatus: ReturnType<typeof vi.fn>;
    getEligibleAvailability: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    fairnessService = {
      getFairnessStatus: vi.fn(),
      getEligibleAvailability: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityConsultationFairnessController],
      providers: [{ provide: ConsultationFairnessService, useValue: fairnessService }],
    }).compile();

    controller = module.get<EventualityConsultationFairnessController>(
      EventualityConsultationFairnessController,
    );
  });

  it('requires expected clinical/creation permissions on both endpoints', () => {
    const statusPerms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      EventualityConsultationFairnessController.prototype.getFairnessStatus,
    );
    const availPerms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      EventualityConsultationFairnessController.prototype.getAvailability,
    );

    expect(statusPerms).toEqual([
      'create:eventualities',
      'create:advisor-payments',
      'attend:aps',
      'attend:consultations',
    ]);
    expect(availPerms).toEqual([
      'create:eventualities',
      'create:advisor-payments',
      'attend:aps',
      'attend:consultations',
    ]);
  });

  it('delegates getFairnessStatus to ConsultationFairnessService', async () => {
    const mockStatus = {
      contractPersonId: 'cp-1',
      fairnessEnabled: true,
      priorityTier: PriorityTier.LOW,
      count90d: 0,
      monthlyCount: 0,
      monthlyCap: 2,
      activeFutureCount: 0,
      maxActiveFuture: 1,
      horizonDays: 30,
      maxBookingDate: '2026-12-29',
      canBookNow: true,
      blockedReason: null,
      nextOpeningDate: null,
    };
    fairnessService.getFairnessStatus.mockResolvedValue(mockStatus);

    const res = await controller.getFairnessStatus({ contractPersonId: 'cp-1' });

    expect(res).toEqual(mockStatus);
    expect(fairnessService.getFairnessStatus).toHaveBeenCalledWith('cp-1');
  });

  it('delegates getAvailability to ConsultationFairnessService', async () => {
    const query = { doctorId: 'doc-1', contractPersonId: 'cp-1', startDate: '2026-11-30' };
    const mockAvail = {
      doctorId: 'doc-1',
      contractPersonId: 'cp-1',
      eligibleSlotsCount: 4,
      days: [],
    };
    fairnessService.getEligibleAvailability.mockResolvedValue(mockAvail);

    const res = await controller.getAvailability(query);

    expect(res).toEqual(mockAvail);
    expect(fairnessService.getEligibleAvailability).toHaveBeenCalledWith(query);
  });
});
