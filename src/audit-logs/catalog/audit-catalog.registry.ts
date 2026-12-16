import { AUDIT_MODULES, type AuditEndpointDefinition } from '../interfaces/audit-log.interface';
import { AUTH_RBAC_AUDIT_CATALOG } from './auth-rbac.audit-catalog';
import { BILLING_SETTINGS_AUDIT_CATALOG } from './billing-settings.audit-catalog';
import { CONTRACTS_PERSONS_AUDIT_CATALOG } from './contracts-persons.audit-catalog';
import { DOCTORS_NURSING_PDF_AUDIT_CATALOG } from './doctors-nursing-pdf.audit-catalog';
import { EVENTUALITIES_AUDIT_CATALOG } from './eventualities.audit-catalog';
import { INVENTORY_AUDIT_CATALOG } from './inventory.audit-catalog';
import { PLANS_SERVICES_AUDIT_CATALOG } from './plans-services.audit-catalog';
import {
  AUDIT_EXCLUDED_HANDLERS,
  REPORTS_SYSTEM_AUDIT_CATALOG,
} from './reports-system.audit-catalog';

const MUTATION_HTTP_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const AUDIT_CATALOG_REGISTRY: ReadonlyMap<string, AuditEndpointDefinition> = new Map([
  ...AUTH_RBAC_AUDIT_CATALOG,
  ...CONTRACTS_PERSONS_AUDIT_CATALOG,
  ...PLANS_SERVICES_AUDIT_CATALOG,
  ...BILLING_SETTINGS_AUDIT_CATALOG,
  ...EVENTUALITIES_AUDIT_CATALOG,
  ...DOCTORS_NURSING_PDF_AUDIT_CATALOG,
  ...INVENTORY_AUDIT_CATALOG,
  ...REPORTS_SYSTEM_AUDIT_CATALOG,
]);

/**
 * Resuelve la definición semántica para un controlador y método HTTP dados.
 * Retorna `null` si está excluido o si es una consulta GET no catalogada.
 */
export function resolveAuditEndpoint(
  controllerName: string,
  handlerName: string,
  httpMethod: string,
): AuditEndpointDefinition | null {
  const key = `${controllerName}.${handlerName}`;
  if (AUDIT_EXCLUDED_HANDLERS.has(key)) {
    return null;
  }

  const catalogEntry = AUDIT_CATALOG_REGISTRY.get(key);
  if (catalogEntry) {
    return catalogEntry;
  }

  const normalizedMethod = httpMethod.toUpperCase();
  if (!MUTATION_HTTP_METHODS.has(normalizedMethod)) {
    return null;
  }

  return {
    module: AUDIT_MODULES.SETTINGS,
    action: `${controllerName.replace(/Controller$/, '').toUpperCase()}_${handlerName.toUpperCase()}`,
    label: `Operación ${normalizedMethod} en ${controllerName.replace(/Controller$/, '')}`,
  };
}
