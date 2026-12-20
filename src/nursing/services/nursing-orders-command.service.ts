import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import {
  EventualityTreatmentItem,
  TreatmentApplicationMode,
} from '../../eventualities/entities/eventuality-treatment-item.entity';
import { User } from '../../users/entities/user.entity';
import { CancelTreatmentOrderDto } from '../dto/cancel-treatment-order.dto';
import {
  CreateTreatmentOrderDto,
  CreateTreatmentOrderItemDto,
} from '../dto/create-treatment-order.dto';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import {
  assertOrderVariantsExistInTx,
  createTreatmentOrderWithItemsInTx,
  findCoveredNursingTreatmentItemIdsInTx,
  updatePendingSyncedOrderInTx,
} from '../helpers/nursing-order-persistence.helper';
import {
  assertEventualityAllowsOrderCreation,
  assertOrderTransitionAllowed,
  canSyncOrderFromConsultation,
} from '../helpers/nursing-treatment.helper';
import { NursingOrdersQueryService } from './nursing-orders-query.service';

@Injectable()
export class NursingOrdersCommandService {
  private readonly logger = new Logger(NursingOrdersCommandService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queryService: NursingOrdersQueryService,
  ) {}

  /**
   * Emite manualmente una orden de aplicación de tratamiento desde una eventualidad.
   */
  @Transactional()
  async createManualOrder(
    dto: CreateTreatmentOrderDto,
    userId: string,
  ): Promise<TreatmentApplicationOrder> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const eventuality = await em.getRepository(Eventuality).findOne({
      where: { id: dto.eventualityId },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventuality', dto.eventualityId);
    assertEventualityAllowsOrderCreation(eventuality.status);

    await assertOrderVariantsExistInTx(em, dto.items);
    const user = await em.getRepository(User).findOne({
      where: { id: userId },
      select: ['id', 'doctorId'],
    });
    const doctorId = user?.doctorId ?? eventuality.doctorId ?? null;

    const order = await createTreatmentOrderWithItemsInTx(em, {
      eventuality,
      doctorId,
      userId,
      clinicalIndications: dto.clinicalIndications ?? null,
      items: dto.items,
    });

    this.logger.log(
      `Orden de tratamiento emitida orderId=${order.id} eventualityId=${eventuality.id}`,
    );
    return this.queryService.findOne(order.id, em);
  }

  /**
   * Sincroniza la orden de enfermería al guardar una consulta clínica (APS o Especializada).
   * Nunca modifica órdenes que ya están IN_PROGRESS o APPLIED.
   */
  @Transactional()
  async syncOrderFromConsultation(
    em: EntityManager,
    eventuality: Eventuality,
    treatmentItems: readonly EventualityTreatmentItem[],
    clinicalIndications: string | null | undefined,
    doctorId: string | null,
    userId: string,
  ): Promise<TreatmentApplicationOrder | null> {
    const manager = em ?? resolveQueryRunner(undefined, this.dataSource).manager;
    const nursingItems = treatmentItems.filter(
      (item) => item.applicationMode === TreatmentApplicationMode.NURSING_ORDER,
    );

    const orderRepo = manager.getRepository(TreatmentApplicationOrder);
    const existingOrders = await orderRepo.find({
      where: { eventualityId: eventuality.id },
      order: { createdAt: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });

    const activeOrAppliedIds = existingOrders
      .filter(
        (o) =>
          o.status === TreatmentApplicationOrderStatus.IN_PROGRESS ||
          o.status === TreatmentApplicationOrderStatus.APPLIED,
      )
      .map((o) => o.id);

    const coveredTreatmentIds = await findCoveredNursingTreatmentItemIdsInTx(
      manager,
      activeOrAppliedIds,
    );
    if (coveredTreatmentIds === null) {
      return null;
    }

    const uncoveredNursingItems = nursingItems.filter((item) => !coveredTreatmentIds.has(item.id));

    const pendingOrder = existingOrders.find((o) => canSyncOrderFromConsultation(o.status));
    if (pendingOrder) {
      return updatePendingSyncedOrderInTx(
        manager,
        pendingOrder,
        uncoveredNursingItems,
        clinicalIndications ?? null,
        doctorId,
      );
    }

    if (uncoveredNursingItems.length === 0) {
      return null;
    }

    const mappedItems: CreateTreatmentOrderItemDto[] = uncoveredNursingItems.map((item) => ({
      treatmentItemId: item.id,
      inventoryVariantId: item.inventoryVariantId ?? null,
      medicationName: item.medicationName,
      dosage: item.dosage ?? null,
      administrationRoute: item.administrationRoute ?? undefined,
      quantityOrdered: Number(item.quantityRequested ?? 1),
      instructions: item.instructions ?? undefined,
    }));

    const created = await createTreatmentOrderWithItemsInTx(manager, {
      eventuality,
      doctorId,
      userId,
      clinicalIndications: clinicalIndications ?? null,
      items: mappedItems,
    });
    this.logger.log(
      `Orden sincronizada desde consulta orderId=${created.id} eventualityId=${eventuality.id}`,
    );
    return created;
  }

  /**
   * Inicia la atención de una orden en enfermería (PENDING -> IN_PROGRESS).
   */
  @Transactional()
  async startOrder(id: string, userId: string): Promise<TreatmentApplicationOrder> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const orderRepo = em.getRepository(TreatmentApplicationOrder);
    const order = await orderRepo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw new EntityNotFoundException('TreatmentApplicationOrder', id);

    assertOrderTransitionAllowed(order.status, TreatmentApplicationOrderStatus.IN_PROGRESS);
    order.status = TreatmentApplicationOrderStatus.IN_PROGRESS;
    order.startedAt = order.startedAt ?? new Date();
    order.appliedByUserId = userId;
    await orderRepo.save(order);

    this.logger.log(`Orden iniciada en enfermería orderId=${order.id}`);
    return this.queryService.findOne(order.id, em);
  }

  /**
   * Cancela una orden en estado PENDING o IN_PROGRESS registrando el motivo obligatorio.
   */
  @Transactional()
  async cancelOrder(
    id: string,
    dto: CancelTreatmentOrderDto,
    userId: string,
  ): Promise<TreatmentApplicationOrder> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const orderRepo = em.getRepository(TreatmentApplicationOrder);
    const order = await orderRepo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) throw new EntityNotFoundException('TreatmentApplicationOrder', id);

    assertOrderTransitionAllowed(order.status, TreatmentApplicationOrderStatus.CANCELLED);
    order.status = TreatmentApplicationOrderStatus.CANCELLED;
    order.cancelledAt = new Date();
    order.cancellationReason = dto.reason;
    order.appliedByUserId = order.appliedByUserId ?? userId;
    await orderRepo.save(order);

    this.logger.log(`Orden cancelada orderId=${order.id}`);
    return this.queryService.findOne(order.id, em);
  }
}
