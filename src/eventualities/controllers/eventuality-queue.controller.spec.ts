import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { of, firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { EventualityQueueService } from '../services/eventuality-queue.service';
import { EventualityQueueController } from './eventuality-queue.controller';

describe('EventualityQueueController', () => {
  let controller: EventualityQueueController;
  let queueService: {
    getQueueDisplaySnapshot: ReturnType<typeof vi.fn>;
    getQueueDisplayStream: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    queueService = {
      getQueueDisplaySnapshot: vi.fn(),
      getQueueDisplayStream: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityQueueController],
      providers: [{ provide: EventualityQueueService, useValue: queueService }],
    }).compile();

    controller = module.get<EventualityQueueController>(EventualityQueueController);
  });

  it('requires read:queue-display permission on both endpoints', () => {
    const getPerms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      EventualityQueueController.prototype.getQueueDisplay,
    );
    const ssePerms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      EventualityQueueController.prototype.streamQueueDisplay,
    );

    expect(getPerms).toEqual(['read:queue-display']);
    expect(ssePerms).toEqual(['read:queue-display']);
  });

  it('delegates getQueueDisplay to EventualityQueueService.getQueueDisplaySnapshot', async () => {
    const snapshot = {
      serverTime: '2026-11-29T14:00:00.000Z',
      currentCalled: [],
      nextUp: [],
      waitingQueue: [],
      totalWaiting: 0,
      stats: { waitingCount: 0, inConsultationCount: 0, attendedTodayCount: 0 },
    };
    queueService.getQueueDisplaySnapshot.mockResolvedValue(snapshot);

    const result = await controller.getQueueDisplay();

    expect(result).toEqual(snapshot);
    expect(queueService.getQueueDisplaySnapshot).toHaveBeenCalledTimes(1);
  });

  it('delegates streamQueueDisplay to EventualityQueueService.getQueueDisplayStream', async () => {
    queueService.getQueueDisplayStream.mockReturnValue(of({ data: { totalWaiting: 2 } }));

    const event = await firstValueFrom(controller.streamQueueDisplay());

    expect(event).toEqual({ data: { totalWaiting: 2 } });
    expect(queueService.getQueueDisplayStream).toHaveBeenCalledTimes(1);
  });
});
