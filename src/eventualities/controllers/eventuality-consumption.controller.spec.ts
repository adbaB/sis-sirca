import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventualityConsumptionController } from './eventuality-consumption.controller';
import { EventualitiesService } from '../services/eventualities.service';

describe('EventualityConsumptionController', () => {
  let controller: EventualityConsumptionController;
  let service: {
    recalculateConsumptionByDate: ReturnType<typeof vi.fn>;
    finalizeEmergency: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      recalculateConsumptionByDate: vi.fn(),
      finalizeEmergency: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityConsumptionController],
      providers: [{ provide: EventualitiesService, useValue: service }],
    }).compile();

    controller = module.get<EventualityConsumptionController>(EventualityConsumptionController);
  });

  it('delegates recalculateConsumptionByDate to service', async () => {
    const dto = { exchangeRateDate: '2026-10-21' };
    const mockRecalculated = { items: [], totals: { totalCosto: 30 } };
    service.recalculateConsumptionByDate.mockResolvedValueOnce(mockRecalculated);

    const result = await controller.recalculateConsumptionByDate('ev-1', dto);
    expect(result).toEqual(mockRecalculated);
    expect(service.recalculateConsumptionByDate).toHaveBeenCalledWith('ev-1', '2026-10-21');
  });

  it('delegates finalizeEmergency to service', async () => {
    service.finalizeEmergency.mockResolvedValueOnce({ id: 'ev-1', status: 'CLOSED' });
    const res = await controller.finalizeEmergency('ev-1');
    expect(res.status).toBe('CLOSED');
    expect(service.finalizeEmergency).toHaveBeenCalledWith('ev-1');
  });
});
