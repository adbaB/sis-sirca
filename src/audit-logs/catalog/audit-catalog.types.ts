import type { AuditEndpointDefinition } from '../interfaces/audit-log.interface';

export type AuditCatalogEntries = ReadonlyArray<readonly [string, AuditEndpointDefinition]>;

/**
 * Helper tipado que valida en tiempo de compilación que cada clave coincida
 * exactamente con un método existente del controlador destino.
 */
export function defineControllerCatalog<TController extends object>(
  controllerName: string,
  methods: Partial<Record<keyof TController & string, AuditEndpointDefinition>>,
): AuditCatalogEntries {
  return Object.entries(methods)
    .filter((entry): entry is [string, AuditEndpointDefinition] => entry[1] !== undefined)
    .map(([methodName, definition]) => [`${controllerName}.${methodName}`, definition] as const);
}
