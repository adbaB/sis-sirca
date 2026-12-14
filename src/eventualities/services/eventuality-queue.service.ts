import { Injectable, Logger, type MessageEvent } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DateTime } from 'luxon';
import {
  catchError,
  EMPTY,
  from,
  fromEvent,
  interval,
  map,
  merge,
  Observable,
  startWith,
  switchMap,
} from 'rxjs';
import { DataSource, EntityManager } from 'typeorm';
import { registerPostCommitHook, resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { QueueDisplaySnapshotDto } from '../dto/queue-display-response.dto';
import { Eventuality } from '../entities/eventuality.entity';
import { EventualityType } from '../enums/eventuality.enum';
import {
  assertFifoClaimAllowed,
  assertFifoPostponeAllowed,
} from '../helpers/aps-queue-fifo.helper';
import {
  lockAndLoadTodayWaitingRowsInTx,
  resolveAuthorizedApsDoctorInTx,
} from '../helpers/aps-queue-tx.helper';
import {
  buildQueueDisplaySnapshot,
  formatNextQueueNumber,
  mapEntityToQueueSourceRow,
  parseQueueNumericSuffix,
} from '../helpers/aps-queue-display.helper';

export const APS_QUEUE_UPDATED_EVENT = 'aps.queue.updated';
const QUEUE_STREAM_HEARTBEAT_MS = 25_000;

export type ApsQueueUpdateAction = 'ENQUEUED' | 'CALLED' | 'ATTENDED' | 'UPDATED';

export interface ApsQueueUpdatedPayload {
  readonly action: ApsQueueUpdateAction;
  readonly eventualityId?: string;
  readonly queueNumber?: string | null;
}

@Injectable()
export class EventualityQueueService {
  private readonly logger = new Logger(EventualityQueueService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** Genera de forma atómica el turno diario APS (`A-001`...) con advisory lock en Postgres. */
  async assignDailyQueueNumber(
    em: EntityManager,
    admissionDate: Date = new Date(),
  ): Promise<string> {
    const dtCaracas = DateTime.fromJSDate(admissionDate).setZone(CARACAS_ZONE);
    const dateStr = dtCaracas.isValid
      ? dtCaracas.toFormat('yyyy-MM-dd')
      : DateTime.now().setZone(CARACAS_ZONE).toFormat('yyyy-MM-dd');
    const dayDt = DateTime.fromISO(dateStr, { zone: CARACAS_ZONE });

    await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`aps_queue:${dateStr}`]);
    const rows = await em
      .getRepository(Eventuality)
      .createQueryBuilder('e')
      .select('e.queueNumber', 'queueNumber')
      .where('e.type = :type', { type: EventualityType.APS })
      .andWhere('e.queueNumber IS NOT NULL')
      .andWhere('COALESCE(e.admissionDate, e.createdAt) BETWEEN :startOfDay AND :endOfDay', {
        startOfDay: dayDt.startOf('day').toJSDate(),
        endOfDay: dayDt.endOf('day').toJSDate(),
      })
      .getRawMany<{ queueNumber: string | null }>();

    const currentMax = rows.reduce(
      (max, row) => Math.max(max, parseQueueNumericSuffix(row.queueNumber)),
      0,
    );
    return formatNextQueueNumber(currentMax);
  }

  /** Asigna un paciente de la cola APS al médico respetando orden FIFO, fija `calledAt` y emite evento post-commit. */
  @Transactional()
  async claimPatient(eventualityId: string, userId: string): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const doctorId = await resolveAuthorizedApsDoctorInTx(em, userId);

    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({ where: { id: eventualityId } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', eventualityId);

    const waitingRows = await lockAndLoadTodayWaitingRowsInTx(
      em,
      eventuality.admissionDate ?? eventuality.createdAt ?? new Date(),
    );
    assertFifoClaimAllowed({ target: eventuality, waitingRows, doctorId });

    if (eventuality.calledAt != null && eventuality.doctorId === doctorId) {
      return eventuality;
    }

    eventuality.doctorId = doctorId;
    eventuality.calledAt = new Date();
    const saved = await evtRepo.save(eventuality);

    registerPostCommitHook(() => {
      this.emitQueueUpdated({
        action: 'CALLED',
        eventualityId: saved.id,
        queueNumber: saved.queueNumber ?? null,
      });
    });
    return saved;
  }

  /** Pospone al final de la cola FIFO el primer turno en espera cuando no acude al llamado. */
  @Transactional()
  async postponeQueuePatient(
    eventualityId: string,
    userId: string,
    reason?: string,
  ): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const doctorId = await resolveAuthorizedApsDoctorInTx(em, userId);

    const evtRepo = em.getRepository(Eventuality);
    const eventuality = await evtRepo.findOne({ where: { id: eventualityId } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', eventualityId);

    const waitingRows = await lockAndLoadTodayWaitingRowsInTx(
      em,
      eventuality.admissionDate ?? eventuality.createdAt ?? new Date(),
    );
    assertFifoPostponeAllowed({ target: eventuality, waitingRows, doctorId });

    eventuality.queueSortAt = new Date();
    eventuality.postponeCount = (eventuality.postponeCount ?? 0) + 1;
    if (eventuality.doctorId === doctorId) {
      eventuality.doctorId = null;
    }
    const saved = await evtRepo.save(eventuality);
    this.logger.log(
      `Turno pospuesto en cola APS eventualityId=${saved.id} postponeCount=${saved.postponeCount} hasReason=${Boolean(reason)}`,
    );

    registerPostCommitHook(() => {
      this.emitQueueUpdated({
        action: 'UPDATED',
        eventualityId: saved.id,
        queueNumber: saved.queueNumber ?? null,
      });
    });
    return saved;
  }

  emitQueueUpdated(payload: ApsQueueUpdatedPayload = { action: 'UPDATED' }): void {
    this.eventEmitter.emit(APS_QUEUE_UPDATED_EVENT, payload);
  }

  /** Retorna el snapshot Cero-PHI actual de la cola APS del día en America/Caracas. */
  async getQueueDisplaySnapshot(): Promise<QueueDisplaySnapshotDto> {
    const nowCaracas = DateTime.now().setZone(CARACAS_ZONE);
    const entities = await this.dataSource
      .getRepository(Eventuality)
      .createQueryBuilder('e')
      .leftJoin('e.person', 'p')
      .leftJoin('e.doctor', 'doc')
      .select([
        'e.id',
        'e.queueNumber',
        'e.status',
        'e.calledAt',
        'e.queueSortAt',
        'e.admissionDate',
        'e.createdAt',
        'e.doctorId',
        'e.clinicName',
        'p.name',
        'doc.firstName',
        'doc.lastName',
      ])
      .where('e.type = :type', { type: EventualityType.APS })
      .andWhere('COALESCE(e.admissionDate, e.createdAt) BETWEEN :startOfDay AND :endOfDay', {
        startOfDay: nowCaracas.startOf('day').toJSDate(),
        endOfDay: nowCaracas.endOf('day').toJSDate(),
      })
      .getMany();

    return buildQueueDisplaySnapshot(
      entities.map((e) => mapEntityToQueueSourceRow(e)),
      nowCaracas.toJSDate(),
    );
  }

  /** Flujo SSE reactivo de snapshots Cero-PHI con snapshot inicial y heartbeat cada 25s. */
  getQueueDisplayStream(): Observable<MessageEvent> {
    const updates$ = fromEvent(this.eventEmitter, APS_QUEUE_UPDATED_EVENT).pipe(
      startWith(null),
      switchMap(() =>
        from(this.getQueueDisplaySnapshot()).pipe(
          map((snapshot): MessageEvent => ({ data: snapshot })),
          catchError((err: unknown) => {
            this.logger.warn(
              `Error emitiendo snapshot SSE cola APS: ${err instanceof Error ? err.message : 'Error desconocido'}`,
            );
            return EMPTY;
          }),
        ),
      ),
    );
    const heartbeat$ = interval(QUEUE_STREAM_HEARTBEAT_MS).pipe(
      map((): MessageEvent => ({
        type: 'heartbeat',
        data: { serverTime: new Date().toISOString() },
      })),
    );
    return merge(updates$, heartbeat$);
  }
}
