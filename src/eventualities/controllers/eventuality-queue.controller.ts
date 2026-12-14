import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { FindEventualitiesDto } from '../dto/find-eventualities.dto';
import { PostponeQueuePatientDto } from '../dto/postpone-queue-patient.dto';
import { QueueDisplaySnapshotDto } from '../dto/queue-display-response.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import { EventualitiesService } from '../services/eventualities.service';
import { EventualityQueueService } from '../services/eventuality-queue.service';

@Controller('eventualities')
export class EventualityQueueController {
  constructor(
    private readonly eventualityQueueService: EventualityQueueService,
    private readonly eventualitiesService: EventualitiesService,
  ) {}

  /**
   * GET /eventualities/aps-overview
   * Retorna listado paginado de solo lectura exclusivo para Consultas APS
   * (habilitado también para Enfermería para visualizar quiénes están en cola/atención).
   */
  @Get('aps-overview')
  @RequirePermissions(
    'read:eventualities',
    'create:eventualities',
    'read:nursing',
    'apply:treatments',
  )
  async getApsOverview(@Query() query: FindEventualitiesDto) {
    const forcedQuery = Object.assign(new FindEventualitiesDto(), {
      page: query.page,
      limit: query.limit,
      status: query.status,
      statuses: query.statuses,
      excludeStatuses: query.excludeStatuses,
      personId: query.personId,
      contractId: query.contractId,
      claimNumber: query.claimNumber,
      search: query.search,
      type: EventualityType.APS,
    });
    return this.eventualitiesService.findAll(forcedQuery);
  }

  /**
   * GET /eventualities/queue-display
   * Retorna el snapshot Cero-PHI de la cola APS en sala de espera.
   */
  @Get('queue-display')
  @RequirePermissions('read:queue-display')
  async getQueueDisplay(): Promise<QueueDisplaySnapshotDto> {
    return this.eventualityQueueService.getQueueDisplaySnapshot();
  }

  /**
   * GET /eventualities/queue-display/stream
   * Stream SSE Cero-PHI con snapshot inicial, actualizaciones en vivo y heartbeat cada 25s.
   */
  @Sse('queue-display/stream')
  @RequirePermissions('read:queue-display')
  streamQueueDisplay(): Observable<MessageEvent> {
    return this.eventualityQueueService.getQueueDisplayStream();
  }

  /**
   * POST /eventualities/:id/postpone-queue
   * Pospone al final de la cola FIFO al primer turno en espera cuando no se presenta al llamado.
   */
  @Post(':id/postpone-queue')
  @RequirePermissions('attend:aps', 'update:eventualities')
  async postponeQueuePatient(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostponeQueuePatientDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<Eventuality> {
    return this.eventualityQueueService.postponeQueuePatient(id, user.userId, dto.reason);
  }
}
