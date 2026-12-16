import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Brackets, EntityManager, Repository } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { QueryInventoryTransfersDto } from '../dto/query-inventory-transfers.dto';
import { InventoryTransfer } from '../entities/inventory-transfer.entity';

export interface PaginatedInventoryTransfers {
  readonly data: InventoryTransfer[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
}

@Injectable()
export class InventoryTransfersQueryService {
  constructor(
    @InjectRepository(InventoryTransfer)
    private readonly transferRepo: Repository<InventoryTransfer>,
  ) {}

  async findAll(query: QueryInventoryTransfersDto): Promise<PaginatedInventoryTransfers> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.max(1, Math.min(100, query.limit ?? 10));

    const qb = this.transferRepo
      .createQueryBuilder('transfer')
      .leftJoinAndSelect('transfer.sourceWarehouse', 'sourceWarehouse')
      .leftJoinAndSelect('transfer.destinationWarehouse', 'destinationWarehouse')
      .leftJoinAndSelect('transfer.performedByUser', 'performedByUser')
      .leftJoinAndSelect('transfer.items', 'items')
      .leftJoinAndSelect('items.variant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .leftJoinAndSelect('items.sourceBatch', 'sourceBatch')
      .orderBy('transfer.transferDate', 'DESC')
      .addOrderBy('transfer.createdAt', 'DESC');

    if (query.sourceWarehouseId) {
      qb.andWhere('transfer.sourceWarehouseId = :sourceWarehouseId', {
        sourceWarehouseId: query.sourceWarehouseId,
      });
    }
    if (query.destinationWarehouseId) {
      qb.andWhere('transfer.destinationWarehouseId = :destinationWarehouseId', {
        destinationWarehouseId: query.destinationWarehouseId,
      });
    }
    if (query.dateFrom) {
      const start = DateTime.fromISO(query.dateFrom, { zone: CARACAS_ZONE })
        .startOf('day')
        .toJSDate();
      qb.andWhere('transfer.transferDate >= :dateFrom', { dateFrom: start });
    }
    if (query.dateTo) {
      const end = DateTime.fromISO(query.dateTo, { zone: CARACAS_ZONE }).endOf('day').toJSDate();
      qb.andWhere('transfer.transferDate <= :dateTo', { dateTo: end });
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('transfer.transferNumber ILIKE :pattern', { pattern })
            .orWhere('transfer.notes ILIKE :pattern', { pattern })
            .orWhere('sourceWarehouse.name ILIKE :pattern', { pattern })
            .orWhere('destinationWarehouse.name ILIKE :pattern', { pattern })
            .orWhere('performedByUser.email ILIKE :pattern', { pattern });
        }),
      );
    }

    const [data, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOne(id: string, em?: EntityManager): Promise<InventoryTransfer> {
    const repo = em ? em.getRepository(InventoryTransfer) : this.transferRepo;
    const transfer = await repo.findOne({
      where: { id },
      relations: {
        sourceWarehouse: true,
        destinationWarehouse: true,
        performedByUser: true,
        items: {
          variant: { product: true },
          sourceBatch: true,
          destinationBatch: true,
        },
      },
      order: { items: { createdAt: 'ASC' } },
    });
    if (!transfer) {
      throw new EntityNotFoundException('InventoryTransfer', id);
    }
    return transfer;
  }
}
