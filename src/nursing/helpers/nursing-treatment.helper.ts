import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { EventualityStatus } from '../../eventualities/entities/eventuality.entity';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import {
  type NursingVitalSigns,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';

const ALLOWED_ORDER_TRANSITIONS: Readonly<
  Record<TreatmentApplicationOrderStatus, ReadonlySet<TreatmentApplicationOrderStatus>>
> = {
  [TreatmentApplicationOrderStatus.PENDING]: new Set([
    TreatmentApplicationOrderStatus.IN_PROGRESS,
    TreatmentApplicationOrderStatus.APPLIED,
    TreatmentApplicationOrderStatus.CANCELLED,
  ]),
  [TreatmentApplicationOrderStatus.IN_PROGRESS]: new Set([
    TreatmentApplicationOrderStatus.APPLIED,
    TreatmentApplicationOrderStatus.CANCELLED,
  ]),
  [TreatmentApplicationOrderStatus.APPLIED]: new Set(),
  [TreatmentApplicationOrderStatus.CANCELLED]: new Set(),
};

const BLOCKED_CREATION_EVENTUALITY_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.CLOSED,
  EventualityStatus.CANCELLED,
  EventualityStatus.REJECTED,
]);

const BLOCKED_EXECUTION_EVENTUALITY_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.CANCELLED,
  EventualityStatus.REJECTED,
]);

export interface NormalizedAppliedItem {
  readonly orderItemId: string;
  readonly isApplied: boolean;
  readonly quantityApplied: number;
}

export interface NormalizedMaterialUsage {
  readonly variantId: string;
  readonly quantityUsed: number;
  readonly notes?: string;
}

export interface ValidateExecutionParams {
  readonly orderItems: ReadonlyArray<{ readonly id: string }>;
  readonly appliedItems: ReadonlyArray<{
    readonly orderItemId: string;
    readonly isApplied: boolean;
    readonly quantityApplied: number;
  }>;
  readonly materials: ReadonlyArray<{
    readonly variantId: string;
    readonly quantityUsed: number;
    readonly notes?: string;
  }>;
  readonly vitalSigns?: NursingVitalSigns | null;
  readonly nursingNotes?: string | null;
}

export interface NursingCoverageChargeParams {
  readonly unitCost: number;
  readonly variantSalePrice?: number | null;
  readonly appliedFactor: number;
  readonly isCoveredByPolicy: boolean;
  readonly quantity: number;
}

export interface NursingCoverageChargeResult {
  readonly unitCost: number;
  readonly totalCost: number;
  readonly effectiveUnitPrice: number;
  readonly calculatedSalePrice: number;
  readonly coveredCharge: number;
}

/**
 * Valida las transiciones válidas del ciclo de vida de una orden de tratamiento.
 */
export function assertOrderTransitionAllowed(
  currentStatus: TreatmentApplicationOrderStatus,
  targetStatus: TreatmentApplicationOrderStatus,
): void {
  const allowed = ALLOWED_ORDER_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.has(targetStatus)) {
    throw new InvalidDomainOperationException(
      `No se permite transicionar la orden de tratamiento desde ${currentStatus} hacia ${targetStatus}.`,
    );
  }
}

/**
 * Determina si una orden puede sincronizarse automáticamente desde la consulta médica.
 */
export function canSyncOrderFromConsultation(status: TreatmentApplicationOrderStatus): boolean {
  return status === TreatmentApplicationOrderStatus.PENDING;
}

/**
 * Verifica que una eventualidad acepte emisión manual de órdenes de tratamiento.
 */
export function assertEventualityAllowsOrderCreation(status: EventualityStatus): void {
  if (BLOCKED_CREATION_EVENTUALITY_STATUSES.has(status)) {
    throw new InvalidDomainOperationException(
      `No se puede emitir una orden de tratamiento en una eventualidad con estado ${status}.`,
    );
  }
}

/**
 * Verifica que una eventualidad permita ejecutar órdenes de tratamiento en enfermería.
 */
export function assertEventualityAllowsOrderExecution(status: EventualityStatus): void {
  if (BLOCKED_EXECUTION_EVENTUALITY_STATUSES.has(status)) {
    throw new InvalidDomainOperationException(
      `No se puede ejecutar una orden de tratamiento en una eventualidad con estado ${status}.`,
    );
  }
}

function hasControlObservations(
  vitalSigns?: NursingVitalSigns | null,
  nursingNotes?: string | null,
): boolean {
  if (nursingNotes && nursingNotes.trim().length > 0) return true;
  if (!vitalSigns) return false;
  return Boolean(
    vitalSigns.ta?.trim() ||
    vitalSigns.fc?.trim() ||
    vitalSigns.fr?.trim() ||
    vitalSigns.temp?.trim() ||
    vitalSigns.satO2?.trim() ||
    vitalSigns.notes?.trim(),
  );
}

/**
 * Valida y normaliza los medicamentos aplicados y materiales consumidos en una ejecución.
 */
export function validateAndNormalizeOrderExecution(params: ValidateExecutionParams): {
  readonly appliedItems: NormalizedAppliedItem[];
  readonly materials: NormalizedMaterialUsage[];
} {
  const validIds = new Set(params.orderItems.map((i) => i.id));
  const seenItemIds = new Set<string>();
  const normalizedApplied: NormalizedAppliedItem[] = [];

  for (const item of params.appliedItems) {
    if (!validIds.has(item.orderItemId)) {
      throw new InvalidDomainOperationException(
        `El renglón "${item.orderItemId}" no pertenece a la orden seleccionada.`,
      );
    }
    if (seenItemIds.has(item.orderItemId)) {
      throw new InvalidDomainOperationException(
        `El renglón "${item.orderItemId}" está duplicado en la ejecución.`,
      );
    }
    seenItemIds.add(item.orderItemId);

    const qty = roundQuantity(Number(item.quantityApplied || 0));
    if (item.isApplied && qty <= 0) {
      throw new InvalidDomainOperationException(
        'Todo medicamento marcado como aplicado debe indicar una cantidad mayor que cero.',
      );
    }
    normalizedApplied.push({
      orderItemId: item.orderItemId,
      isApplied: item.isApplied,
      quantityApplied: item.isApplied ? qty : 0,
    });
  }

  const normalizedMaterials: NormalizedMaterialUsage[] = [];
  for (const mat of params.materials) {
    const qty = roundQuantity(Number(mat.quantityUsed || 0));
    if (qty <= 0) {
      throw new InvalidDomainOperationException(
        'Todo material utilizado debe indicar una cantidad mayor que cero.',
      );
    }
    normalizedMaterials.push({
      variantId: mat.variantId,
      quantityUsed: qty,
      notes: mat.notes?.trim() || undefined,
    });
  }

  const hasAnyAppliedMed = normalizedApplied.some((i) => i.isApplied && i.quantityApplied > 0);
  const hasAnyMaterial = normalizedMaterials.length > 0;
  if (
    !hasAnyAppliedMed &&
    !hasAnyMaterial &&
    !hasControlObservations(params.vitalSigns, params.nursingNotes)
  ) {
    throw new InvalidDomainOperationException(
      'Debe confirmar al menos un medicamento aplicado, un material utilizado o registrar signos vitales/notas de control.',
    );
  }

  return { appliedItems: normalizedApplied, materials: normalizedMaterials };
}

/**
 * Calcula costo de inventario, precio efectivo y monto cubierto por póliza en enfermería.
 */
export function calculateNursingCoverageCharge(
  params: NursingCoverageChargeParams,
): NursingCoverageChargeResult {
  const unitCost = roundMoney(Number(params.unitCost));
  const quantity = roundQuantity(Number(params.quantity));
  const totalCost = roundMoney(unitCost * quantity);
  const effectiveUnitPrice =
    params.variantSalePrice !== null && params.variantSalePrice !== undefined
      ? roundMoney(Number(params.variantSalePrice))
      : roundMoney(unitCost * Number(params.appliedFactor));
  const calculatedSalePrice = roundMoney(effectiveUnitPrice * quantity);
  const coveredCharge = params.isCoveredByPolicy ? calculatedSalePrice : 0;

  return {
    unitCost,
    totalCost,
    effectiveUnitPrice,
    calculatedSalePrice,
    coveredCharge,
  };
}

/**
 * Construye una descripción legible para un insumo o medicamento SIRCA descontado en enfermería.
 */
export function buildNursingItemDisplayName(
  productName: string | undefined | null,
  variant: Pick<InventoryProductVariant, 'sku' | 'concentration' | 'sizeOrGauge' | 'presentation'>,
): string {
  const parts = [
    productName?.trim(),
    variant.concentration?.trim(),
    variant.sizeOrGauge?.trim(),
    variant.presentation?.trim(),
  ].filter((part): part is string => Boolean(part && part.length > 0));
  return parts.length > 0 ? parts.join(' ') : variant.sku;
}
