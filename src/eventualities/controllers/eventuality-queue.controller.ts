import { Controller, Get, type MessageEvent, Sse } from '@nestjs/common';
import { Observable } from 'rxjs';
import { RequirePermissions } from '../../auth/decorators';
import { QueueDisplaySnapshotDto } from '../dto/queue-display-response.dto';
import { EventualityQueueService } from '../services/eventuality-queue.service';

@Controller('eventualities')
export class EventualityQueueController {
  constructor(private readonly eventualityQueueService: EventualityQueueService) {}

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
}
