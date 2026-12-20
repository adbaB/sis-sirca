import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { classifyExpirationStatus, roundMoney, roundQuantity } from './inventory-domain.helper';

export interface ComputeAdjustmentLineInput {
  readonly direction: InventoryAdjustmentDirection;
  readonly theoreticalStock: number;
  readonly physicalStock: number;
  readonly explicitUnitCost?: number | null;
  readonly fallbackUnitCost?: number | null;
}

export interface AdjustmentLineMetrics {
  readonly direction: InventoryAdjustmentDirection;
  readonly theoreticalStock: number;
  readonly physicalStock: number;
  readonly deltaQuantity: number;
  readonly unitCost: number;
  readonly costImpact: number;
}

export interface AdjustmentSummaryLineInput {
  readonly direction: InventoryAdjustmentDirection;
  readonly deltaQuantity: number;
  readonly unitCost: number;
  readonly unitCostBs?: number;
}

export interface AdjustmentDocumentSummary {
  readonly totalPositiveUnits: number;
  readonly totalNegativeUnits: number;
  readonly netCostImpact: number;
  readonly netCostImpactBs: number;
}

export interface BatchStatusTransitionInput {
  readonly currentStatus: InventoryBatchStatus;
  readonly targetStatus: InventoryBatchStatus;
  readonly availableQuantity: number;
  readonly currentVariantStock: number;
  readonly expirationDate?: Date | string | null;
  readonly referenceDate?: Date;
}

export interface BatchStatusTransitionPlan {
  readonly nextBatchStatus: InventoryBatchStatus;
  readonly nextBatchAvailableQuantity: number;
  readonly stockBefore: number;
  readonly stockAfter: number;
  readonly movementType: InventoryMovementType;
  readonly movementQuantity: number;
}

export function computeAdjustmentLineMetrics(
  input: ComputeAdjustmentLineInput,
): AdjustmentLineMetrics {
  const theoretical = roundQuantity(Number(input.theoreticalStock));
  const physical = roundQuantity(Number(input.physicalStock));
  if (theoretical < 0 || physical < 0) {
    throw new InvalidDomainOperationException(
      'El stock teórico y el conteo físico deben ser mayores o iguales a cero.',
    );
  }
  const delta =
    input.direction === InventoryAdjustmentDirection.POSITIVE
      ? roundQuantity(physical - theoretical)
      : roundQuantity(theoretical - physical);
  if (delta <= 0) {
    const relation = input.direction === InventoryAdjustmentDirection.POSITIVE ? 'mayor' : 'menor';
    throw new InvalidDomainOperationException(
      `Para un ajuste ${input.direction}, el conteo físico (${physical}) debe ser ${relation} que el stock teórico (${theoretical}).`,
    );
  }
  const rawCost =
    input.explicitUnitCost !== undefined && input.explicitUnitCost !== null
      ? Number(input.explicitUnitCost)
      : Number(input.fallbackUnitCost ?? 0);
  if (rawCost < 0) {
    throw new InvalidDomainOperationException(
      'El costo unitario del ajuste no puede ser negativo.',
    );
  }
  const unitCost = roundMoney(rawCost);
  const sign = input.direction === InventoryAdjustmentDirection.POSITIVE ? 1 : -1;
  return {
    direction: input.direction,
    theoreticalStock: theoretical,
    physicalStock: physical,
    deltaQuantity: delta,
    unitCost,
    costImpact: roundMoney(sign * delta * unitCost),
  };
}

export function summarizeAdjustmentDocument(
  lines: readonly AdjustmentSummaryLineInput[],
): AdjustmentDocumentSummary {
  let totalPositiveUnits = 0;
  let totalNegativeUnits = 0;
  let netCostImpact = 0;
  let netCostImpactBs = 0;
  for (const line of lines) {
    const qty = roundQuantity(Number(line.deltaQuantity));
    const lineCost = roundMoney(qty * roundMoney(Number(line.unitCost)));
    const lineCostBs = roundMoney(qty * roundMoney(Number(line.unitCostBs ?? 0)));
    if (line.direction === InventoryAdjustmentDirection.POSITIVE) {
      totalPositiveUnits = roundQuantity(totalPositiveUnits + qty);
      netCostImpact = roundMoney(netCostImpact + lineCost);
      netCostImpactBs = roundMoney(netCostImpactBs + lineCostBs);
    } else {
      totalNegativeUnits = roundQuantity(totalNegativeUnits + qty);
      netCostImpact = roundMoney(netCostImpact - lineCost);
      netCostImpactBs = roundMoney(netCostImpactBs - lineCostBs);
    }
  }
  return { totalPositiveUnits, totalNegativeUnits, netCostImpact, netCostImpactBs };
}

export function evaluateBatchStatusTransition(
  input: BatchStatusTransitionInput,
): BatchStatusTransitionPlan {
  const { currentStatus, targetStatus } = input;
  if (currentStatus === targetStatus) {
    throw new InvalidDomainOperationException(`El lote ya se encuentra en estado ${targetStatus}.`);
  }
  if (currentStatus === InventoryBatchStatus.DEPLETED) {
    throw new InvalidDomainOperationException(
      'No se puede cambiar manualmente el estado de un lote agotado (DEPLETED).',
    );
  }
  if (currentStatus === InventoryBatchStatus.EXPIRED) {
    throw new InvalidDomainOperationException(
      'Un lote EXPIRED no puede reactivarse; registre un Documento de Ajuste positivo.',
    );
  }
  const qty = roundQuantity(Number(input.availableQuantity));
  const stockBefore = roundQuantity(Number(input.currentVariantStock));
  if (
    currentStatus === InventoryBatchStatus.ACTIVE &&
    targetStatus === InventoryBatchStatus.QUARANTINE
  ) {
    return {
      nextBatchStatus: InventoryBatchStatus.QUARANTINE,
      nextBatchAvailableQuantity: qty,
      stockBefore,
      stockAfter: roundQuantity(Math.max(0, stockBefore - qty)),
      movementType: InventoryMovementType.QUARANTINE_IN,
      movementQuantity: qty,
    };
  }
  if (
    currentStatus === InventoryBatchStatus.QUARANTINE &&
    targetStatus === InventoryBatchStatus.ACTIVE
  ) {
    if (classifyExpirationStatus(input.expirationDate, input.referenceDate) === 'EXPIRED') {
      throw new InvalidDomainOperationException(
        'No se puede liberar a ACTIVE un lote cuya fecha de vencimiento ya expiró.',
      );
    }
    return {
      nextBatchStatus: InventoryBatchStatus.ACTIVE,
      nextBatchAvailableQuantity: qty,
      stockBefore,
      stockAfter: roundQuantity(stockBefore + qty),
      movementType: InventoryMovementType.QUARANTINE_OUT,
      movementQuantity: qty,
    };
  }
  if (targetStatus === InventoryBatchStatus.EXPIRED) {
    const stockAfter =
      currentStatus === InventoryBatchStatus.ACTIVE
        ? roundQuantity(Math.max(0, stockBefore - qty))
        : stockBefore;
    return {
      nextBatchStatus: InventoryBatchStatus.EXPIRED,
      nextBatchAvailableQuantity: 0,
      stockBefore,
      stockAfter,
      movementType: InventoryMovementType.EXIT_EXPIRED,
      movementQuantity: qty,
    };
  }
  throw new InvalidDomainOperationException(
    `Transición de estado de lote no permitida (${currentStatus} -> ${targetStatus}).`,
  );
}
