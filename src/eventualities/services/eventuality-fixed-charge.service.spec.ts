import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import type { MedicalService } from '../../plans/entities/medical-service.entity';
import { ConsumptionCategory } from '../entities/eventuality-extraction-detail.entity';
import type { EventualityTypeFixedCharge } from '../entities/eventuality-type-fixed-charge.entity';
import { EventualityType } from '../enums/eventuality.enum';
import { EventualityFixedChargeService } from './eventuality-fixed-charge.service';

const SRV_ID = '11111111-1111-4111-8111-111111111111';

function makeService() {
  const fixedChargeRepo = {
    find: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn((data: Record<string, unknown>) => ({ ...data })),
    save: vi.fn(async (entity: Record<string, unknown>) => ({ id: 'fc-1', ...entity })),
    remove: vi.fn(),
  } as unknown as Repository<EventualityTypeFixedCharge>;

  const medicalServiceRepo = {
    findOne: vi.fn(),
  } as unknown as Repository<MedicalService>;

  const service = new EventualityFixedChargeService(fixedChargeRepo, medicalServiceRepo);
  return { service, fixedChargeRepo, medicalServiceRepo };
}

describe('EventualityFixedChargeService', () => {
  it('lists only active fixed charges by default filtered by eventualityType', async () => {
    const { service, fixedChargeRepo } = makeService();
    vi.mocked(fixedChargeRepo.find).mockResolvedValue([]);

    await service.findAll({ eventualityType: EventualityType.EMERGENCY });

    expect(fixedChargeRepo.find).toHaveBeenCalledWith({
      where: { eventualityType: EventualityType.EMERGENCY, isActive: true },
      relations: { medicalService: true },
      order: { eventualityType: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
  });

  it('includes inactive charges when includeInactive is true', async () => {
    const { service, fixedChargeRepo } = makeService();
    vi.mocked(fixedChargeRepo.find).mockResolvedValue([]);

    await service.findAll({ includeInactive: true });

    expect(fixedChargeRepo.find).toHaveBeenCalledWith({
      where: {},
      relations: { medicalService: true },
      order: { eventualityType: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
  });

  it('throws EntityNotFoundException when creating with unknown medicalServiceId', async () => {
    const { service, medicalServiceRepo } = makeService();
    vi.mocked(medicalServiceRepo.findOne).mockResolvedValue(null);

    await expect(
      service.create({
        eventualityType: EventualityType.EMERGENCY,
        medicalServiceId: SRV_ID,
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(EntityNotFoundException);
  });

  it('throws InvalidDomainOperationException when medicalService is inactive', async () => {
    const { service, medicalServiceRepo } = makeService();
    vi.mocked(medicalServiceRepo.findOne).mockResolvedValue({
      id: SRV_ID,
      name: 'Servicio Descontinuado',
      cost: 15,
      isActive: false,
    } as MedicalService);

    await expect(
      service.create({
        eventualityType: EventualityType.EMERGENCY,
        medicalServiceId: SRV_ID,
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(InvalidDomainOperationException);
  });

  it('creates a fixed charge from catalog defaults and assigns next sortOrder automatically', async () => {
    const { service, fixedChargeRepo, medicalServiceRepo } = makeService();
    vi.mocked(medicalServiceRepo.findOne).mockResolvedValue({
      id: SRV_ID,
      code: 'EM-01',
      name: 'Derecho de Emergencia',
      cost: 25,
      isActive: true,
    } as MedicalService);
    vi.mocked(fixedChargeRepo.findOne)
      .mockResolvedValueOnce({ id: 'fc-prev', sortOrder: 2 } as EventualityTypeFixedCharge)
      .mockResolvedValueOnce({
        id: 'fc-1',
        eventualityType: EventualityType.APS,
        medicalServiceId: SRV_ID,
        category: ConsumptionCategory.SERVICIO,
        itemName: 'Derecho de Emergencia',
        quantity: 1,
        unitCost: 25,
        isActive: true,
        sortOrder: 3,
      } as EventualityTypeFixedCharge);

    const created = await service.create({
      eventualityType: EventualityType.APS,
      medicalServiceId: SRV_ID,
      quantity: 1,
    });

    expect(fixedChargeRepo.create).toHaveBeenCalledWith({
      eventualityType: EventualityType.APS,
      medicalServiceId: SRV_ID,
      category: ConsumptionCategory.SERVICIO,
      itemName: 'Derecho de Emergencia',
      quantity: 1,
      unitCost: 25,
      isActive: true,
      sortOrder: 3,
    });
    expect(created.sortOrder).toBe(3);
  });

  it('updates explicit fields on an existing fixed charge', async () => {
    const { service, fixedChargeRepo } = makeService();
    const existing = {
      id: 'fc-1',
      eventualityType: EventualityType.EMERGENCY,
      medicalServiceId: SRV_ID,
      category: ConsumptionCategory.SERVICIO,
      itemName: 'Anterior',
      quantity: 1,
      unitCost: 10,
      isActive: true,
      sortOrder: 0,
    } as EventualityTypeFixedCharge;

    vi.mocked(fixedChargeRepo.findOne)
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce({
        ...existing,
        itemName: 'Actualizado',
        unitCost: 20,
        isActive: false,
      });

    const updated = await service.update('fc-1', {
      itemName: 'Actualizado',
      unitCost: 20,
      isActive: false,
    });

    expect(existing.itemName).toBe('Actualizado');
    expect(existing.unitCost).toBe(20);
    expect(existing.isActive).toBe(false);
    expect(fixedChargeRepo.save).toHaveBeenCalledWith(existing);
    expect(updated.unitCost).toBe(20);
  });

  it('removes an existing fixed charge and throws on missing id', async () => {
    const { service, fixedChargeRepo } = makeService();
    const existing = {
      id: 'fc-1',
      eventualityType: EventualityType.STUDY,
      medicalServiceId: SRV_ID,
    } as EventualityTypeFixedCharge;

    vi.mocked(fixedChargeRepo.findOne).mockResolvedValueOnce(existing);
    const res = await service.remove('fc-1');
    expect(res).toEqual({ deleted: true, id: 'fc-1' });
    expect(fixedChargeRepo.remove).toHaveBeenCalledWith(existing);

    vi.mocked(fixedChargeRepo.findOne).mockResolvedValueOnce(null);
    await expect(service.remove('missing')).rejects.toBeInstanceOf(EntityNotFoundException);
  });
});
