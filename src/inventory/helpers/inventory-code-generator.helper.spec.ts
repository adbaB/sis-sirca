import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { SystemCounter } from '../../common/entities/system-counter.entity';
import { allocateSequentialCode } from './inventory-code-generator.helper';

describe('inventory-code-generator.helper', () => {
  it('debe inicializar el contador en 1 si no existe y avanzar a 2 con bloqueo pesimista', async () => {
    const counterRepo = {
      findOne: vi.fn().mockResolvedValue(null),
      create: vi.fn((payload: Partial<SystemCounter>) => ({ ...payload })),
      save: vi.fn(async (entity: SystemCounter) => entity),
    };
    const em = {
      getRepository: vi.fn().mockReturnValue(counterRepo),
    } as unknown as EntityManager;

    const code = await allocateSequentialCode(em, 'inv_prod_med', 'MED', 4, async () => false);

    expect(code).toBe('MED-0001');
    expect(counterRepo.findOne).toHaveBeenCalledWith({
      where: { key: 'inv_prod_med' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(counterRepo.save).toHaveBeenCalledWith({ key: 'inv_prod_med', value: 2 });
  });

  it('debe incrementar el contador existente y saltar códigos ya ocupados según existsFn', async () => {
    const existingCounter = { key: 'inv_category_code', value: 3 };
    const counterRepo = {
      findOne: vi.fn().mockResolvedValue(existingCounter),
      create: vi.fn(),
      save: vi.fn(async (entity: SystemCounter) => entity),
    };
    const em = {
      getRepository: vi.fn().mockReturnValue(counterRepo),
    } as unknown as EntityManager;

    const existsFn = vi.fn(async (candidate: string) => ['CAT-003', 'CAT-004'].includes(candidate));

    const code = await allocateSequentialCode(em, 'inv_category_code', 'CAT', 3, existsFn);

    expect(code).toBe('CAT-005');
    expect(existsFn).toHaveBeenCalledTimes(3);
    expect(counterRepo.save).toHaveBeenCalledWith({ key: 'inv_category_code', value: 6 });
  });
});
