import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../../nursing/entities/treatment-application-order.entity';
import { CancelEventualityDto } from '../dto/cancel-eventuality.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityExtractionDetail } from '../entities/eventuality-extraction-detail.entity';
import {
  EventualityInterconsultation,
  InterconsultationStatus,
} from '../entities/eventuality-interconsultation.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { EventualityStatus } from '../enums/eventuality.enum';
import {
  assertEventualityCancellable,
  hasActiveDispensedInventory,
} from '../helpers/eventuality-cancellation.helper';

/**
 * Servicio especializado para anular/cancelar eventualidades antes de facturación,
 * liberando reservas de cobertura y cerrando artefactos clínicos aún pendientes.
 */
@Injectable()
export class EventualityCancellationService {
  private readonly logger = new Logger(EventualityCancellationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
  ) {}

  @Transactional()
  async cancelEventuality(
    id: string,
    dto: CancelEventualityDto,
    actorUserId?: string,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!eventuality) {
      throw new EntityNotFoundException('Eventualidad', id);
    }

    const nursingOrders = await em.getRepository(TreatmentApplicationOrder).find({
      where: { eventualityId: id },
    });
    const extractionDetails = await em.getRepository(EventualityExtractionDetail).find({
      where: { eventualityId: id },
    });

    assertEventualityCancellable({
      status: eventuality.status,
      nursingOrderStatuses: nursingOrders.map((order) => order.status),
      hasDispensedInventory: hasActiveDispensedInventory(extractionDetails),
    });

    const reservedAmount = Number(eventuality.reservedCoverageAmount || 0);
    if (reservedAmount > 0) {
      await this.coveragePeriodService.updateLockedCoverageAmount(
        eventuality.coveragePeriodId,
        reservedAmount,
        0,
        em,
      );
    }

    await this.cancelOpenArtifactsInTx(em, id, nursingOrders);

    eventuality.status = EventualityStatus.CANCELLED;
    eventuality.rejectionReason = dto.reason;
    eventuality.reservedCoverageAmount = 0;
    eventuality.totalCoverageDeducted = 0;
    eventuality.closedAt = new Date();

    const saved = await evtRepo.save(eventuality);
    this.logger.log(
      `Eventualidad anulada eventualityId=${saved.id} actorUserId=${actorUserId ?? 'unknown'}`,
    );
    return saved;
  }

  private async cancelOpenArtifactsInTx(
    em: EntityManager,
    eventualityId: string,
    nursingOrders: readonly TreatmentApplicationOrder[],
  ): Promise<void> {
    const pendingOrders = nursingOrders.filter(
      (order) => order.status === TreatmentApplicationOrderStatus.PENDING,
    );
    if (pendingOrders.length > 0) {
      const orderRepo = em.getRepository(TreatmentApplicationOrder);
      const cancelNote = 'Orden cancelada automáticamente por anulación de la eventualidad.';
      for (const order of pendingOrders) {
        order.status = TreatmentApplicationOrderStatus.CANCELLED;
        order.nursingNotes = order.nursingNotes
          ? `${order.nursingNotes}\n${cancelNote}`
          : cancelNote;
      }
      await orderRepo.save(pendingOrders);
    }

    const reqRepo = em.getRepository(EventualityServiceRequest);
    const pendingRequests = await reqRepo.find({
      where: { eventualityId, status: ServiceRequestStatus.PENDING },
    });
    if (pendingRequests.length > 0) {
      for (const request of pendingRequests) {
        request.status = ServiceRequestStatus.CANCELLED;
      }
      await reqRepo.save(pendingRequests);
    }

    const icRepo = em.getRepository(EventualityInterconsultation);
    const openInterconsultations = await icRepo.find({
      where: {
        eventualityId,
        status: In([InterconsultationStatus.PENDING, InterconsultationStatus.IN_PROGRESS]),
      },
    });
    if (openInterconsultations.length > 0) {
      for (const ic of openInterconsultations) {
        ic.status = InterconsultationStatus.CANCELLED;
      }
      await icRepo.save(openInterconsultations);
    }
  }
}
