import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { InventoryMovementType } from '../entities/inventory-movement.entity';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAFF_DISPENSATION_MOVEMENT_TYPES = new Set<InventoryMovementType>([
  InventoryMovementType.EXIT_DISPENSATION,
  InventoryMovementType.EXIT_EVENTUALITY,
  InventoryMovementType.EXIT_NURSING_APPLICATION,
]);

export interface StaffDispensationMetadataInput {
  readonly clinicalReason?: string | null;
  readonly staffDepartment?: string | null;
  readonly staffRole?: string | null;
  readonly authorizerUserId?: string | null;
}

export interface ValidatedStaffDispensationMetadata {
  readonly clinicalReason: string;
  readonly staffDepartment: string;
  readonly staffRole: string;
  readonly authorizerUserId: string;
}

export interface StaffDispensationRequirementInput {
  readonly isInternalStaffContract?: boolean | null;
  readonly movementType?: InventoryMovementType | null;
}

export interface AuthorizerDisplaySource {
  readonly email: string;
  readonly doctor?: { firstName?: string | null; lastName?: string | null } | null;
  readonly advisor?: { name?: string | null } | null;
}

export interface ResolvedStaffDispensationTarget {
  readonly contractId: string;
  readonly contractPersonId: string;
  readonly eventualityId: string | null;
}

export interface RecordStaffDispensationInput {
  readonly contractId: string;
  readonly contractPersonId: string;
  readonly eventualityId?: string | null;
  readonly inventoryMovementId?: string | null;
  readonly metadata?: StaffDispensationMetadataInput | null;
  readonly createdByUserId: string;
}

/**
 * Determina si un contrato corresponde a personal interno SIRCA.
 */
export function isInternalStaffContract(
  contract?: { isInternalStaff?: boolean | null } | null,
): boolean {
  return contract?.isInternalStaff === true;
}

/**
 * Determina si la operación de salida o aplicación requiere metadatos obligatorios
 * de respaldo para dispensación al personal SIRCA.
 */
export function requiresStaffDispensationMetadata(
  input: StaffDispensationRequirementInput,
): boolean {
  if (!input.isInternalStaffContract) {
    return false;
  }
  if (!input.movementType) {
    return true;
  }
  return STAFF_DISPENSATION_MOVEMENT_TYPES.has(input.movementType);
}

/**
 * Valida y normaliza los metadatos obligatorios de entrega al personal interno SIRCA.
 */
export function validateStaffDispensationMetadata(
  metadata?: StaffDispensationMetadataInput | null,
): ValidatedStaffDispensationMetadata {
  if (!metadata) {
    throw new InvalidDomainOperationException(
      'Las entregas a personal interno SIRCA requieren motivo clínico, departamento, cargo y autorizador.',
    );
  }

  const clinicalReason = (metadata.clinicalReason ?? '').trim();
  const staffDepartment = (metadata.staffDepartment ?? '').trim();
  const staffRole = (metadata.staffRole ?? '').trim();
  const authorizerUserId = (metadata.authorizerUserId ?? '').trim();

  if (clinicalReason.length < 5) {
    throw new InvalidDomainOperationException(
      'El motivo clínico de dispensación al personal debe tener al menos 5 caracteres.',
    );
  }
  if (staffDepartment.length < 2) {
    throw new InvalidDomainOperationException(
      'El departamento del colaborador debe tener al menos 2 caracteres.',
    );
  }
  if (staffRole.length < 2) {
    throw new InvalidDomainOperationException(
      'El cargo del colaborador debe tener al menos 2 caracteres.',
    );
  }
  if (!UUID_REGEX.test(authorizerUserId)) {
    throw new InvalidDomainOperationException(
      'El identificador del usuario autorizador debe ser un UUID válido.',
    );
  }

  return {
    clinicalReason,
    staffDepartment,
    staffRole,
    authorizerUserId,
  };
}

/**
 * Resuelve el nombre legible del usuario autorizador a partir de su perfil médico, asesor o correo.
 */
export function resolveAuthorizerDisplayName(user: AuthorizerDisplaySource): string {
  const doctorFullName = [user.doctor?.firstName, user.doctor?.lastName]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim())
    .join(' ');

  const candidate = doctorFullName || user.advisor?.name?.trim() || user.email.trim();

  const normalized = candidate.slice(0, 180).trim();
  return normalized.length >= 2 ? normalized : 'Usuario SIRCA';
}
