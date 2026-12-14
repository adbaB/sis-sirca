import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS_KEY } from '../../auth/decorators';
import { EventualityStatus } from '../enums/eventuality.enum';
import { EventualityCancellationService } from '../services/eventuality-cancellation.service';
import { EventualityCancellationController } from './eventuality-cancellation.controller';

describe('EventualityCancellationController', () => {
  let controller: EventualityCancellationController;
  let cancellationService: {
    cancelEventuality: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    cancellationService = {
      cancelEventuality: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventualityCancellationController],
      providers: [{ provide: EventualityCancellationService, useValue: cancellationService }],
    }).compile();

    controller = module.get<EventualityCancellationController>(EventualityCancellationController);
  });

  it('exige el permiso dedicado cancel:eventualities', () => {
    const perms = Reflect.getMetadata(
      PERMISSIONS_KEY,
      EventualityCancellationController.prototype.cancelEventuality,
    );

    expect(perms).toEqual(['cancel:eventualities']);
  });

  it('delega cancelEventuality al servicio con el id, dto y userId', async () => {
    const expected = { id: 'evt-1', status: EventualityStatus.CANCELLED };
    cancellationService.cancelEventuality.mockResolvedValue(expected);

    const dto = { reason: 'Ingreso duplicado en recepción' };
    const result = await controller.cancelEventuality('evt-1', dto, {
      userId: 'user-99',
      roleId: 'role-1',
    });

    expect(result).toEqual(expected);
    expect(cancellationService.cancelEventuality).toHaveBeenCalledWith('evt-1', dto, 'user-99');
  });
});
