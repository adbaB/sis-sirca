import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Brackets, Repository } from 'typeorm';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { QueryAvailableVariantsDto } from '../dto/query-inventory.dto';
import { QueryInventoryMovementsDto } from '../dto/query-inventory-movements.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  type AvailableInventoryVariantDto,
  mapToAvailableVariantDto,
  matchesAvailableVariantFilter,
} from '../helpers/inventory-available-variant.helper';
import {
  computeInventoryKpiSummary,
  type InventoryKpiSummary,
  normalizeSearchToken,
} from '../helpers/inventory-search.helper';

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
  ) {}

  async findBatches(variantId?: string): Promise<InventoryBatch[]> {
    return this.batchRepo.find({
      where: variantId ? { variantId } : undefined,
      relations: { variant: { product: true } },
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
      .orderBy('movement.createdAt', 'DESC');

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
  ): Promise<AvailableInventoryVariantDto[]> {
    const variants = await this.variantRepo.find({
      where: { isActive: true },
      relations: { product: true, batches: true },
      order: { sku: 'ASC' },
    });
    const token = query.search ? normalizeSearchToken(query.search) : '';

    return variants
      .filter((v) => matchesAvailableVariantFilter(v, query, token))
      .map((v) => mapToAvailableVariantDto(v))
      .sort((a, b) => a.productName.localeCompare(b.productName) || a.sku.localeCompare(b.sku));
  }

  async getKpiSummary(): Promise<InventoryKpiSummary> {
    const variants = await this.variantRepo.find({
      where: { isActive: true },
      relations: { product: true },
    });
    const activeBatches = await this.batchRepo.find({
      where: { status: InventoryBatchStatus.ACTIVE },
    });
    return computeInventoryKpiSummary(variants, activeBatches);
  }
}
