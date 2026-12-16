import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { AuditRecordEventPayload } from '../interfaces/audit-log.interface';
import { AuditWriterService } from '../services/audit-writer.service';

@Injectable()
export class AuditEventListener {
  constructor(private readonly auditWriter: AuditWriterService) {}

  @OnEvent('audit.record', { async: true })
  async handleAuditRecord(payload: AuditRecordEventPayload): Promise<void> {
    await this.auditWriter.recordSystemEvent(payload);
  }
}
