import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductType } from '../entities/inventory-product.entity';
import { InventoryStockQueryService } from './inventory-stock-query.service';

describe('InventoryStockQueryService', () => {
  let service: InventoryStockQueryService;
  let variantRepo: { find: ReturnType<typeof vi.fn> };
  let batchRepo: { find: ReturnType<typeof vi.fn> };
  let movementRepo: { createQueryBuilder: ReturnType<typeof vi.fn> };
  let warehouseRepo: { find: ReturnType<typeof vi.fn> };
  let roleRepo: { findOne: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    variantRepo = { find: vi.fn() };
    batchRepo = { find: vi.fn() };
    movementRepo = { createQueryBuilder: vi.fn() };
    warehouseRepo = {
      find: vi.fn().mockResolvedValue([
        {
          id: 'wh-principal',
          code: 'ALM-PRINCIPAL',
          name: 'Almacén Principal',
          isDefault: true,
          allowsDispatch: true,
          allowsTreatmentApplication: false,
          isActive: true,
        },
        {
          id: 'wh-enfermeria',
          code: 'ALM-ENFERMERIA',
          name: 'Almacén de Enfermería',
          isDefault: false,
          allowsDispatch: false,
          allowsTreatmentApplication: true,
          isActive: true,
        },
      ]),
    };
    roleRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 'role-inv',
        permissions: [{ name: 'read:inventory' }],
      }),
    };
    service = new InventoryStockQueryService(
      variantRepo as unknown as ConstructorParameters<typeof InventoryStockQueryService>[0],
      batchRepo as unknown as ConstructorParameters<typeof InventoryStockQueryService>[1],
      movementRepo as unknown as ConstructorParameters<typeof InventoryStockQueryService>[2],
      warehouseRepo as unknown as ConstructorParameters<typeof InventoryStockQueryService>[3],
      roleRepo as unknown as ConstructorParameters<typeof InventoryStockQueryService>[4],
    );
  });

  it('calcula KPIs de productos, alertas de stock y vencimientos', async () => {
    variantRepo.find.mockResolvedValue([
      {
        id: 'v1',
        currentStock: 0,
        minStock: 10,
        product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
      },
      {
        id: 'v2',
        currentStock: 3,
        minStock: 5,
        product: { id: 'p1', productType: InventoryProductType.MEDICAMENTO },
      },
      {
        id: 'v3',
        currentStock: 50,
        minStock: 10,
        product: { id: 'p2', productType: InventoryProductType.MATERIAL_MEDICO },
      },
    ]);
    batchRepo.find.mockResolvedValue([
      { id: 'b1', availableQuantity: 5, expirationDate: '2020-01-01' },
    ]);

    const kpis = await service.getKpiSummary();
    expect(kpis).toEqual({
      totalProducts: 2,
      totalVariants: 3,
      medicationCount: 1,
      materialCount: 1,
      lowStockCount: 1,
      outOfStockCount: 1,
      expiringSoonBatchesCount: 0,
      expiredBatchesCount: 1,
    });
  });

  it('pagina y filtra movimientos en servidor con QueryBuilder', async () => {
    const qb = {
      leftJoinAndSelect: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getManyAndCount: vi.fn().mockResolvedValue([[{ id: 'mov-1' }], 25]),
    };
    movementRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await service.findMovementsPaginated({
      page: 2,
      limit: 10,
      movementType: InventoryMovementType.EXIT_EVENTUALITY,
      search: 'amox',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-27',
    });

    expect(result).toEqual({
      data: [{ id: 'mov-1' }],
      total: 25,
      page: 2,
      limit: 10,
      totalPages: 3,
    });
    expect(qb.skip).toHaveBeenCalledWith(10);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(qb.andWhere).toHaveBeenCalled();
  });

  it('filtra variantes disponibles por tipo, stock, búsqueda y alerta de vencimiento', async () => {
    variantRepo.find.mockResolvedValue([
      {
        id: 'v-med',
        productId: 'p1',
        sku: 'AMOX-500',
        concentration: '500 mg',
        unitOfMeasure: 'TABLETA',
        currentStock: 12,
        minStock: 5,
        unitCost: 0.4,
        salePrice: 0.8,
        isActive: true,
        product: {
          id: 'p1',
          code: 'MED-001',
          name: 'Amoxicilina',
          productType: InventoryProductType.MEDICAMENTO,
          isCoveredByPolicy: true,
          isActive: true,
          activeIngredients: ['Amoxicilina'],
        },
        batches: [
          {
            warehouseId: 'wh-principal',
            status: InventoryBatchStatus.ACTIVE,
            availableQuantity: 12,
            expirationDate: '2029-05-01',
          },
        ],
      },
      {
        id: 'v-zero',
        productId: 'p2',
        sku: 'YEL-22G',
        unitOfMeasure: 'UNIDAD',
        currentStock: 0,
        minStock: 10,
        unitCost: 0.9,
        salePrice: null,
        isActive: true,
        product: {
          id: 'p2',
          code: 'MAT-001',
          name: 'Yelco 22G',
          productType: InventoryProductType.MATERIAL_MEDICO,
          isCoveredByPolicy: true,
          isActive: true,
          activeIngredients: [],
        },
        batches: [],
      },
    ]);

    const available = await service.findAvailableVariants({
      search: 'amox',
      productType: InventoryProductType.MEDICAMENTO,
      includeOutOfStock: false,
    });

    expect(available).toHaveLength(1);
    expect(available[0]).toMatchObject({
      id: 'v-med',
      productName: 'Amoxicilina',
      currentStock: 12,
      stockStatus: 'OK',
      nearestExpirationDate: '2029-05-01',
    });

    const withOutOfStock = await service.findAvailableVariants({ includeOutOfStock: true });
    expect(withOutOfStock).toHaveLength(2);
  });

  it('restringe obligatoriamente el stock a almacenes con allowsTreatmentApplication=true cuando el usuario carece de read:inventory (Médico APS)', async () => {
    roleRepo.findOne.mockResolvedValue({
      id: 'role-doctor',
      permissions: [{ name: 'attend:aps' }],
    });
    variantRepo.find.mockResolvedValue([
      {
        id: 'v-med',
        productId: 'p1',
        sku: 'AMOX-500',
        unitOfMeasure: 'TABLETA',
        currentStock: 25,
        minStock: 5,
        unitCost: 0.4,
        salePrice: 0.8,
        isActive: true,
        product: {
          id: 'p1',
          code: 'MED-001',
          name: 'Amoxicilina',
          productType: InventoryProductType.MEDICAMENTO,
          isCoveredByPolicy: true,
          isActive: true,
          activeIngredients: ['Amoxicilina'],
        },
        batches: [
          {
            warehouseId: 'wh-principal',
            status: InventoryBatchStatus.ACTIVE,
            availableQuantity: 20,
            expirationDate: '2028-01-01',
          },
          {
            warehouseId: 'wh-enfermeria',
            status: InventoryBatchStatus.ACTIVE,
            availableQuantity: 5,
            expirationDate: '2029-05-01',
          },
        ],
      },
    ]);

    const available = await service.findAvailableVariants(
      { includeOutOfStock: false },
      { userId: 'doc-user', roleId: 'role-doctor' },
    );

    expect(available).toHaveLength(1);
    expect(available[0].currentStock).toBe(5);
    expect(available[0].nearestExpirationDate).toBe('2029-05-01');
    expect(available[0].warehouseStocks).toHaveLength(1);
    expect(available[0].warehouseStocks?.[0].warehouseId).toBe('wh-enfermeria');
  });
});
