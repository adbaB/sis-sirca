import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Brackets, EntityManager, Repository } from 'typeorm';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { CARACAS_ZONE, getCaracasNow } from '../../common/utils/date.util';
import { QueryNursingOrdersDto } from '../dto/query-nursing-orders.dto';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';

export interface PaginatedTreatmentApplicationOrders {
  readonly data: TreatmentApplicationOrder[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
}

export interface NursingQueueSummary {
  readonly pendingCount: number;
  readonly inProgressCount: number;
  readonly appliedTodayCount: number;
  readonly cancelledCount: number;
}

@Injectable()
export class NursingOrdersQueryService {
  constructor(
    @InjectRepository(TreatmentApplicationOrder)
    private readonly orderRepo: Repository<TreatmentApplicationOrder>,
  ) {}

  /**
   * Lista paginada y filtrable de órdenes de aplicación de tratamiento para la cola de enfermería.
   */
  async findAll(query: QueryNursingOrdersDto): Promise<PaginatedTreatmentApplicationOrders> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.max(1, Math.min(100, query.limit ?? 20));

    const qb = this.orderRepo
      .createQueryBuilder('ord')
      .leftJoinAndSelect('ord.eventuality', 'eventuality')
      .leftJoinAndSelect('ord.person', 'person')
      .leftJoinAndSelect('ord.orderedByDoctor', 'orderedByDoctor')
      .leftJoinAndSelect('ord.warehouse', 'warehouse')
      .leftJoinAndSelect('ord.items', 'items')
      .leftJoinAndSelect('items.variant', 'itemVariant')
      .leftJoinAndSelect('itemVariant.product', 'itemProduct')
      .leftJoinAndSelect('ord.materials', 'materials')
      .leftJoinAndSelect('materials.variant', 'matVariant')
      .leftJoinAndSelect('matVariant.product', 'matProduct')
      .orderBy('ord.createdAt', 'DESC')
      .addOrderBy('items.createdAt', 'ASC')
      .addOrderBy('materials.createdAt', 'ASC');

    if (query.status) {
      qb.andWhere('ord.status = :status', { status: query.status });
    }
    if (query.eventualityId) {
      qb.andWhere('ord.eventualityId = :eventualityId', { eventualityId: query.eventualityId });
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('ord.orderNumber ILIKE :pattern', { pattern })
            .orWhere('person.name ILIKE :pattern', { pattern })
            .orWhere('person.identityCard ILIKE :pattern', { pattern })
            .orWhere('eventuality.claimNumber ILIKE :pattern', { pattern });
        }),
      );
    }
    if (query.dateFrom) {
      const start = DateTime.fromISO(query.dateFrom, { zone: CARACAS_ZONE })
        .startOf('day')
        .toJSDate();
      qb.andWhere('ord.createdAt >= :dateFrom', { dateFrom: start });
    }
    if (query.dateTo) {
      const end = DateTime.fromISO(query.dateTo, { zone: CARACAS_ZONE }).endOf('day').toJSDate();
      qb.andWhere('ord.createdAt <= :dateTo', { dateTo: end });
    }

    const [data, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { data, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  /**
   * Calcula KPIs de la cola de enfermería (pendientes, en atención, aplicadas hoy y canceladas).
   */
  async getQueueSummary(): Promise<NursingQueueSummary> {
    const now = getCaracasNow();
    const todayStart = now.startOf('day').toJSDate();
    const todayEnd = now.endOf('day').toJSDate();

    const [pendingCount, inProgressCount, appliedTodayCount, cancelledCount] = await Promise.all([
      this.orderRepo.count({ where: { status: TreatmentApplicationOrderStatus.PENDING } }),
      this.orderRepo.count({ where: { status: TreatmentApplicationOrderStatus.IN_PROGRESS } }),
      this.orderRepo
        .createQueryBuilder('ord')
        .where('ord.status = :status', { status: TreatmentApplicationOrderStatus.APPLIED })
        .andWhere('ord.appliedAt >= :todayStart', { todayStart })
        .andWhere('ord.appliedAt <= :todayEnd', { todayEnd })
        .getCount(),
      this.orderRepo.count({ where: { status: TreatmentApplicationOrderStatus.CANCELLED } }),
    ]);

    return { pendingCount, inProgressCount, appliedTodayCount, cancelledCount };
  }

  /**
   * Lista todas las órdenes asociadas a una eventualidad específica.
   */
  async findByEventuality(eventualityId: string): Promise<TreatmentApplicationOrder[]> {
    return this.orderRepo.find({
      where: { eventualityId },
      relations: {
        person: true,
        orderedByDoctor: true,
        warehouse: true,
        items: { variant: { product: true } },
        materials: { variant: { product: true } },
      },
      order: { createdAt: 'DESC', items: { createdAt: 'ASC' } },
    });
  }

  /**
   * Obtiene una orden hidratada por UUID o lanza EntityNotFoundException.
   */
  async findOne(id: string, em?: EntityManager): Promise<TreatmentApplicationOrder> {
    const repo = em ? em.getRepository(TreatmentApplicationOrder) : this.orderRepo;
    const order = await repo.findOne({
      where: { id },
      relations: {
        eventuality: { contractPerson: { contract: true, plan: true } },
        person: true,
        orderedByDoctor: true,
        orderedByUser: true,
        appliedByUser: true,
        warehouse: true,
        items: { variant: { product: true } },
        materials: { variant: { product: true } },
      },
      order: { items: { createdAt: 'ASC' }, materials: { createdAt: 'ASC' } },
    });
    if (!order) throw new EntityNotFoundException('TreatmentApplicationOrder', id);
    return order;
  }
}
