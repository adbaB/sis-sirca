import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditLog } from '../entities/audit-log.entity';
import type {
  AuditEndpointDefinition,
  AuditRecordEventPayload,
  AuditStatus,
  CreateAuditLogInput,
} from '../interfaces/audit-log.interface';
import { sanitizeAuditMetadata } from '../helpers/audit-sanitizer.helper';
import { buildSemanticSummary, extractEntityIdentifiers } from '../helpers/audit-summary.helper';
import { AuditActorResolverService } from './audit-actor-resolver.service';

export interface HttpAuditJobPayload {
  readonly definition: AuditEndpointDefinition;
  readonly userId?: string | null;
  readonly fallbackEmail?: string | null;
  readonly status: AuditStatus;
  readonly httpMethod: string;
  readonly httpPath: string | null;
  readonly httpStatus: number;
  readonly durationMs: number;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
  readonly params: Record<string, unknown>;
  readonly requestBody: unknown;
  readonly responseBody?: unknown;
  readonly alsMetadata?: Record<string, unknown>;
  readonly fileMetadata?: Record<string, unknown> | null;
  readonly errorMessage?: string | null;
}

@Injectable()
export class AuditWriterService {
  private readonly logger = new Logger(AuditWriterService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly actorResolver: AuditActorResolverService,
  ) {}

  /**
   * Despacha la escritura de auditoría HTTP fuera de la transacción y del ciclo de respuesta.
   */
  enqueueHttpAudit(payload: HttpAuditJobPayload): void {
    setImmediate(() => {
      void this.persistHttpAudit(payload);
    });
  }

  /**
   * Persiste un evento de auditoría HTTP resolviendo el actor y sanitizando metadatos Cero-PHI.
   */
  async persistHttpAudit(payload: HttpAuditJobPayload): Promise<void> {
    try {
      const actor = await this.actorResolver.resolveUserActor(
        payload.userId,
        payload.fallbackEmail,
      );
      const { entityId, entityCode } = extractEntityIdentifiers(
        payload.params,
        payload.requestBody,
        payload.responseBody,
        payload.definition,
      );
      const summary = buildSemanticSummary({
        definition: payload.definition,
        status: payload.status,
        entityCode,
        requestBody: payload.requestBody,
        responseBody: payload.responseBody,
        errorMessage: payload.errorMessage,
      });

      const mergedMeta: Record<string, unknown> = {
        ...this.asPlainObject(payload.requestBody),
        ...(payload.alsMetadata ?? {}),
        ...(payload.fileMetadata ? { file: payload.fileMetadata } : {}),
        ...(payload.errorMessage ? { error: payload.errorMessage.slice(0, 160) } : {}),
      };

      const sanitizedMetadata = sanitizeAuditMetadata(mergedMeta, {
        isClinicalModule: payload.definition.isClinical,
      });

      await this.insertLog({
        actor,
        module: payload.definition.module,
        action: payload.definition.action,
        actionLabel: payload.definition.label,
        entityType: payload.definition.entityType ?? null,
        entityId,
        entityCode,
        summary,
        status: payload.status,
        httpMethod: payload.httpMethod,
        httpPath: payload.httpPath,
        httpStatus: payload.httpStatus,
        durationMs: Math.max(0, Math.round(payload.durationMs)),
        ipAddress: payload.ipAddress,
        userAgent: payload.userAgent,
        requestId: payload.requestId,
        metadata: sanitizedMetadata,
      });
    } catch (error: unknown) {
      this.logger.error(
        `Error persistiendo log HTTP [${payload.definition.action}]: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Registra eventos originados por procesos internos (Crons o Chatbot WhatsApp).
   */
  async recordSystemEvent(payload: AuditRecordEventPayload): Promise<void> {
    try {
      const sanitizedMetadata = sanitizeAuditMetadata(payload.metadata ?? {});
      await this.insertLog({
        actor: {
          actorType: payload.actorType,
          actorUserId: payload.actorUserId ?? null,
          actorEmail: payload.actorEmail ?? null,
          actorDisplayName: payload.actorDisplayName ?? 'Sistema',
          actorRole: payload.actorRole ?? null,
        },
        module: payload.module,
        action: payload.action,
        actionLabel: payload.actionLabel,
        entityType: payload.entityType ?? null,
        entityId: payload.entityId ?? null,
        entityCode: payload.entityCode ?? null,
        summary: payload.summary,
        status: payload.status ?? 'SUCCESS',
        httpMethod: null,
        httpPath: null,
        httpStatus: null,
        durationMs: null,
        ipAddress: null,
        userAgent: null,
        requestId: null,
        metadata: sanitizedMetadata,
      });
    } catch (error: unknown) {
      this.logger.error(
        `Error persistiendo log de sistema [${payload.action}]: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async insertLog(input: CreateAuditLogInput): Promise<void> {
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(AuditLog)
      .values({
        actorType: input.actor.actorType,
        actorUserId: input.actor.actorUserId,
        actorEmail: input.actor.actorEmail,
        actorDisplayName: input.actor.actorDisplayName,
        actorRole: input.actor.actorRole,
        module: input.module,
        action: input.action,
        actionLabel: input.actionLabel,
        entityType: input.entityType,
        entityId: input.entityId,
        entityCode: input.entityCode,
        summary: input.summary,
        status: input.status,
        httpMethod: input.httpMethod,
        httpPath: input.httpPath,
        httpStatus: input.httpStatus,
        durationMs: input.durationMs,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
        metadata: input.metadata,
      })
      .execute();
  }

  private asPlainObject(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Buffer.isBuffer(value)) {
      return {};
    }
    return value as Record<string, unknown>;
  }
}
