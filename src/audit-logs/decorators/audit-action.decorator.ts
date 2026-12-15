import { SetMetadata } from '@nestjs/common';
import type { AuditEndpointDefinition } from '../interfaces/audit-log.interface';

export const AUDIT_ACTION_KEY = 'audit:action';
export const AUDIT_EXCLUDE_KEY = 'audit:exclude';

/**
 * Define explícitamente los metadatos de auditoría semántica para un endpoint.
 */
export const AuditAction = (definition: AuditEndpointDefinition) =>
  SetMetadata(AUDIT_ACTION_KEY, definition);

/**
 * Excluye explícitamente un endpoint del registro automático de auditoría HTTP.
 */
export const AuditExclude = () => SetMetadata(AUDIT_EXCLUDE_KEY, true);
