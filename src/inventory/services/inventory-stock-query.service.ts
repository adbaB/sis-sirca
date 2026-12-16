import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Brackets, Repository } from 'typeorm';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { Role } from '../../roles/entities/role.entity';
import { QueryAvailableVariantsDto } from '../dto/query-inventory.dto';
import { QueryInventoryMovementsDto } from '../dto/query-inventory-movements.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { InventoryWarehouse } from '../entities/inventory-warehouse.entity';
import {
  type AvailableInventoryVariantDto,
  mapToAvailableVariantDto,
  matchesAvailableVariantFilter,
} from '../helpers/inventory-available-variant.helper';
import { type InventoryKpiSummary, normalizeSearchToken } from '../helpers/inventory-search.helper';
import {
  filterWarehousesByCapability,
  resolveEffectiveVariantScope,
} from '../helpers/inventory-warehouse.helper';
import { filterAndComputeWarehouseKpis } from '../helpers/inventory-warehouse-stock.helper';

export type { AvailableInventoryVariantDto };

export interface PaginatedInventoryMovements {
  readonly data: InventoryMovement[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
}

@Injectable()
export class InventoryStockQueryService {
  constructor(
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    @InjectRepository(InventoryBatch)
    private readonly batchRepo: Repository<InventoryBatch>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
    @InjectRepository(InventoryWarehouse)
    private readonly warehouseRepo: Repository<InventoryWarehouse>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
  ) {}

  async findBatches(variantId?: string, warehouseId?: string): Promise<InventoryBatch[]> {
    return this.batchRepo.find({
      where: {
        ...(variantId ? { variantId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      relations: { variant: { product: true }, warehouse: true },
      order: { expirationDate: 'ASC', createdAt: 'DESC' },
    });
  }

  async findMovementsPaginated(
    query: QueryInventoryMovementsDto,
  ): Promise<PaginatedInventoryMovements> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.max(1, Math.min(100, query.limit ?? 10));

    const qb = this.movementRepo
      .createQueryBuilder('movement')
      .leftJoinAndSelect('movement.variant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .leftJoinAndSelect('movement.batch', 'batch')
      .leftJoinAndSelect('movement.warehouse', 'warehouse')
      .leftJoinAndSelect('movement.transfer', 'transfer')
      .orderBy('movement.createdAt', 'DESC');

    if (query.warehouseId) {
      qb.andWhere('movement.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    }
    if (query.variantId)
      qb.andWhere('movement.variantId = :variantId', { variantId: query.variantId });
    if (query.productId)
      qb.andWhere('variant.productId = :productId', { productId: query.productId });
    if (query.batchId) qb.andWhere('movement.batchId = :batchId', { batchId: query.batchId });
    if (query.movementType) {
      qb.andWhere('movement.movementType = :movementType', { movementType: query.movementType });
    }
    if (query.eventualityId) {
      qb.andWhere('movement.eventualityId = :eventualityId', {
        eventualityId: query.eventualityId,
      });
    }
    if (query.dateFrom) {
      const start = DateTime.fromISO(query.dateFrom, { zone: CARACAS_ZONE })
        .startOf('day')
        .toJSDate();
      qb.andWhere('movement.createdAt >= :dateFrom', { dateFrom: start });
    }
    if (query.dateTo) {
      const end = DateTime.fromISO(query.dateTo, { zone: CARACAS_ZONE }).endOf('day').toJSDate();
      qb.andWhere('movement.createdAt <= :dateTo', { dateTo: end });
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('product.name ILIKE :pattern', { pattern })
            .orWhere('product.code ILIKE :pattern', { pattern })
            .orWhere('variant.sku ILIKE :pattern', { pattern })
            .orWhere('batch.batchNumber ILIKE :pattern', { pattern })
            .orWhere('warehouse.name ILIKE :pattern', { pattern })
            .orWhere('movement.reasonOrNotes ILIKE :pattern', { pattern });
        }),
      );
    }

    const [data, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findAvailableVariants(
    query: QueryAvailableVariantsDto,
    user?: JwtPayload,
  ): Promise<AvailableInventoryVariantDto[]> {
    const userHasReadInventory = await this.resolveHasReadInventory(user);
    const scope = resolveEffectiveVariantScope({
      requestedWarehouseId: query.warehouseId,
      requestedCapability: query.capability,
      userHasReadInventory,
    });

    const activeWarehouses = await this.warehouseRepo.find({
      where: { isActive: true },
      order: { isDefault: 'DESC', name: 'ASC' },
    });

    let allowedWarehouseIds: ReadonlySet<string> | undefined;
    if (scope.effectiveCapability || scope.requestedWarehouseId || scope.enforceTreatmentOnly) {
      const capable = filterWarehousesByCapability(activeWarehouses, scope.effectiveCapability);
      const filtered = scope.requestedWarehouseId
        ? capable.filter((w) => w.id === scope.requestedWarehouseId)
        : capable;
      allowedWarehouseIds = new Set(filtered.map((w) => w.id));
    }

    const variants = await this.variantRepo.find({
      where: { isActive: true },
      relations: { product: true, batches: true },
      order: { sku: 'ASC' },
    });
    const token = query.search ? normalizeSearchToken(query.search) : '';
    const scopeOptions = {
      allowedWarehouseIds,
      warehouses: activeWarehouses.length > 0 ? activeWarehouses : undefined,
    };

    return variants
      .filter((v) => matchesAvailableVariantFilter(v, query, token, scopeOptions))
      .map((v) => mapToAvailableVariantDto(v, scopeOptions))
      .sort((a, b) => a.productName.localeCompare(b.productName) || a.sku.localeCompare(b.sku));
  }

  async getKpiSummary(warehouseId?: string): Promise<InventoryKpiSummary> {
    const variants = await this.variantRepo.find({
      where: { isActive: true },
      relations: { product: true },
    });
    const activeBatches = await this.batchRepo.find({
      where: {
        status: InventoryBatchStatus.ACTIVE,
        ...(warehouseId ? { warehouseId } : {}),
      },
    });
    return filterAndComputeWarehouseKpis(variants, activeBatches, warehouseId);
  }

  private async resolveHasReadInventory(user?: JwtPayload): Promise<boolean> {
    if (!user?.roleId) return true;
    const role = await this.roleRepo.findOne({
      where: { id: user.roleId },
      relations: { permissions: true },
    });
    if (!role) return false;
    return (role.permissions ?? []).some((p) => p.name === 'read:inventory');
  }
}
