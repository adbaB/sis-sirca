import { InvalidDomainOperationException } from '../../common/exceptions';

export type WarehouseCapability = 'DISPATCH' | 'TREATMENT_APPLICATION';

export interface WarehouseCapabilityShape {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly allowsDispatch: boolean;
  readonly allowsTreatmentApplication: boolean;
  readonly isActive: boolean;
}

export interface EffectiveVariantScopeInput {
  readonly requestedWarehouseId?: string;
  readonly requestedCapability?: WarehouseCapability;
  readonly userHasReadInventory: boolean;
}

export interface EffectiveVariantScope {
  readonly requestedWarehouseId?: string;
  readonly effectiveCapability?: WarehouseCapability;
  readonly enforceTreatmentOnly: boolean;
}

/**
 * Valida que un almacén esté activo y habilitado para la capacidad operativa solicitada.
 */
export function assertWarehouseAllowsCapability(
  warehouse: WarehouseCapabilityShape,
  capability: WarehouseCapability,
): void {
  if (!warehouse.isActive) {
    throw new InvalidDomainOperationException(
      `El almacén "${warehouse.name}" está inactivo y no admite operaciones.`,
    );
  }
  if (capability === 'DISPATCH' && !warehouse.allowsDispatch) {
    throw new InvalidDomainOperationException(
      `El almacén "${warehouse.name}" no está habilitado para realizar despachos.`,
    );
  }
  if (capability === 'TREATMENT_APPLICATION' && !warehouse.allowsTreatmentApplication) {
    throw new InvalidDomainOperationException(
      `El almacén "${warehouse.name}" no está habilitado para aplicar tratamientos.`,
    );
  }
}

/**
 * Impide desactivar o eliminar el almacén por defecto o un almacén que aún posea stock activo.
 */
export function assertWarehouseCanBeDeactivated(
  warehouse: Pick<WarehouseCapabilityShape, 'name' | 'isDefault'>,
  activeStockInWarehouse: number,
): void {
  if (warehouse.isDefault) {
    throw new InvalidDomainOperationException(
      `El almacén "${warehouse.name}" es el almacén principal por defecto y no puede desactivarse ni eliminarse.`,
    );
  }
  if (activeStockInWarehouse > 0) {
    throw new InvalidDomainOperationException(
      `No se puede desactivar ni eliminar "${warehouse.name}" porque posee ${activeStockInWarehouse} unidad(es) de stock activo. Transfiera o ajuste el inventario primero.`,
    );
  }
}

/**
 * Determina el alcance efectivo de consulta de variantes disponibles según el rol del usuario.
 * Si el usuario no posee `read:inventory` (ej. Médico APS o Enfermería), se fuerza
 * obligatoriamente la visibilidad exclusiva hacia almacenes habilitados para tratamientos.
 */
export function resolveEffectiveVariantScope(
  input: EffectiveVariantScopeInput,
): EffectiveVariantScope {
  if (!input.userHasReadInventory) {
    return {
      requestedWarehouseId: input.requestedWarehouseId,
      effectiveCapability: 'TREATMENT_APPLICATION',
      enforceTreatmentOnly: true,
    };
  }
  return {
    requestedWarehouseId: input.requestedWarehouseId,
    effectiveCapability: input.requestedCapability,
    enforceTreatmentOnly: input.requestedCapability === 'TREATMENT_APPLICATION',
  };
}

/**
 * Filtra los almacenes activos según una capacidad operativa opcional.
 */
export function filterWarehousesByCapability<T extends WarehouseCapabilityShape>(
  warehouses: readonly T[],
  capability?: WarehouseCapability,
): T[] {
  const active = warehouses.filter((w) => w.isActive);
  if (capability === 'DISPATCH') {
    return active.filter((w) => w.allowsDispatch);
  }
  if (capability === 'TREATMENT_APPLICATION') {
    return active.filter((w) => w.allowsTreatmentApplication);
  }
  return active;
}
