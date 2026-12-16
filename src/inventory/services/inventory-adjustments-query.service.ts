import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, Repository } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions';
import { QueryInventoryAdjustmentsDto } from '../dto/query-inventory-adjustments.dto';
import { InventoryAdjustmentDocument } from '../entities/inventory-adjustment-document.entity';

export interface PaginatedInventoryAdjustments {
  readonly data: InventoryAdjustmentDocument[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
}

@Injectable()
export class InventoryAdjustmentsQueryService {
  constructor(
    @InjectRepository(InventoryAdjustmentDocument)
    private readonly docRepo: Repository<InventoryAdjustmentDocument>,
  ) {}

  async findAll(query: QueryInventoryAdjustmentsDto): Promise<PaginatedInventoryAdjustments> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.max(1, Math.min(100, query.limit ?? 10));

    const qb = this.docRepo
      .createQueryBuilder('doc')
      .leftJoinAndSelect('doc.warehouse', 'warehouse')
      .leftJoinAndSelect('doc.performedByUser', 'performedByUser')
      .leftJoinAndSelect('doc.items', 'items')
      .leftJoinAndSelect('items.variant', 'variant')
      .leftJoinAndSelect('variant.product', 'product')
      .leftJoinAndSelect('items.batch', 'batch')
      .orderBy('doc.adjustmentDate', 'DESC')
      .addOrderBy('doc.createdAt', 'DESC');

    if (query.warehouseId) {
      qb.andWhere('doc.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    }
    if (query.reasonCategory) {
      qb.andWhere('doc.reasonCategory = :reasonCategory', { reasonCategory: query.reasonCategory });
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('doc.documentNumber ILIKE :pattern', { pattern })
            .orWhere('doc.reasonNotes ILIKE :pattern', { pattern })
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

  async findOne(id: string, em?: EntityManager): Promise<InventoryAdjustmentDocument> {
    const repo = em ? em.getRepository(InventoryAdjustmentDocument) : this.docRepo;
    const doc = await repo.findOne({
      where: { id },
      relations: {
        warehouse: true,
        performedByUser: true,
        items: { variant: { product: true }, batch: true },
      },
      order: { items: { createdAt: 'ASC' } },
    });
    if (!doc) throw new EntityNotFoundException('InventoryAdjustmentDocument', id);
    return doc;
  }
}
