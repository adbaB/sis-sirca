import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EntityAlreadyExistsException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { InventoryActiveIngredientsService } from './inventory-active-ingredients.service';

describe('InventoryActiveIngredientsService', () => {
  let service: InventoryActiveIngredientsService;
  let ingredientRepo: {
    find: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };

  const sampleCatalog = [
    {
      id: 'ing-1',
      name: 'Amoxicilina',
      normalizedName: 'AMOXICILINA',
      aliases: [],
      therapeuticGroup: 'Antibióticos',
      isActive: true,
    },
    {
      id: 'ing-2',
      name: 'Acetaminofén',
      normalizedName: 'ACETAMINOFEN',
      aliases: ['PARACETAMOL'],
      therapeuticGroup: 'Analgésicos',
      isActive: true,
    },
  ];

  beforeEach(() => {
    ingredientRepo = {
      find: vi.fn().mockResolvedValue(sampleCatalog),
      create: vi.fn((payload) => ({ id: 'ing-new', ...payload })),
      save: vi.fn(async (entity) => entity),
    };

    service = new InventoryActiveIngredientsService(
      ingredientRepo as unknown as ConstructorParameters<
        typeof InventoryActiveIngredientsService
      >[0],
    );
  });

  it('debe bloquear creación si coincide exactamente con un nombre o alias existente', async () => {
    await expect(service.create({ name: 'Paracetamol' })).rejects.toThrow(
      EntityAlreadyExistsException,
    );
  });

  it('debe alertar si el nombre tiene un posible error ortográfico respecto al catálogo', async () => {
    await expect(service.create({ name: 'Amoxisilna' })).rejects.toThrow(
      InvalidDomainOperationException,
    );
  });

  it('debe permitir crear principio activo nuevo y normalizado cuando no hay duplicado ni typo', async () => {
    const created = await service.create({
      name: 'Loratadina',
      therapeuticGroup: 'Antialérgicos',
    });

    expect(created.normalizedName).toBe('LORATADINA');
    expect(ingredientRepo.save).toHaveBeenCalledTimes(1);
  });

  it('debe permitir forceCreate cuando el usuario confirma intencionalmente', async () => {
    const created = await service.create({
      name: 'Amoxisilna Especial',
      forceCreate: true,
    });
    expect(created.name).toBe('Amoxisilna Especial');
  });

  it('debe consultar sin filtrar isActive y reactivar un principio activo inactivo coincidente', async () => {
    const inactiveIngredient = {
      id: 'ing-inactive',
      name: 'Ibuprofeno Viejo',
      normalizedName: 'IBUPROFENO',
      aliases: [],
      therapeuticGroup: 'Antiguo',
      isActive: false,
    };
    ingredientRepo.find.mockResolvedValue([...sampleCatalog, inactiveIngredient]);

    const reactivated = await service.create({
      name: 'Ibuprofeno',
      aliases: ['Advil'],
      therapeuticGroup: 'AINEs',
    });

    expect(ingredientRepo.find).toHaveBeenCalledWith();
    expect(reactivated).toMatchObject({
      id: 'ing-inactive',
      name: 'Ibuprofeno',
      normalizedName: 'IBUPROFENO',
      aliases: ['ADVIL'],
      therapeuticGroup: 'AINEs',
      isActive: true,
    });
    expect(ingredientRepo.save).toHaveBeenCalledWith(inactiveIngredient);
  });
});
