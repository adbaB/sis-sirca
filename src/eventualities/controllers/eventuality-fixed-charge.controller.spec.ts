import { describe, expect, it, vi } from 'vitest';
import { ConsumptionCategory } from '../entities/eventuality-extraction-detail.entity';
import { EventualityType } from '../enums/eventuality.enum';
import type { EventualityFixedChargeService } from '../services/eventuality-fixed-charge.service';
import { EventualityFixedChargeController } from './eventuality-fixed-charge.controller';

describe('EventualityFixedChargeController', () => {
  it('delegates CRUD endpoints to EventualityFixedChargeService', async () => {
    const mockService = {
      findAll: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'fc-1' }),
      update: vi.fn().mockResolvedValue({ id: 'fc-1', unitCost: 30 }),
      remove: vi.fn().mockResolvedValue({ deleted: true, id: 'fc-1' }),
    } as unknown as EventualityFixedChargeService;

    const controller = new EventualityFixedChargeController(mockService);

    await controller.findAll({ eventualityType: EventualityType.EMERGENCY, includeInactive: true });
    expect(mockService.findAll).toHaveBeenCalledWith({
      eventualityType: EventualityType.EMERGENCY,
      includeInactive: true,
    });

    await controller.create({
      eventualityType: EventualityType.EMERGENCY,
      medicalServiceId: '11111111-1111-4111-8111-111111111111',
      category: ConsumptionCategory.SERVICIO,
      itemName: 'Derecho de Sala',
      quantity: 1,
      unitCost: 25,
    });
    expect(mockService.create).toHaveBeenCalledTimes(1);

    await controller.update('fc-1', { unitCost: 30 });
    expect(mockService.update).toHaveBeenCalledWith('fc-1', { unitCost: 30 });

    await controller.remove('fc-1');
    expect(mockService.remove).toHaveBeenCalledWith('fc-1');
  });
});
