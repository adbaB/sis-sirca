import { DateTime } from 'luxon';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { CARACAS_ZONE, getCaracasNow } from '../../common/utils/date.util';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { computeTotalCostBs } from './inventory-bolivares.helper';
import { roundMoney, roundQuantity } from './inventory-domain.helper';

export type LedgerDirection = 'ENTRY' | 'EXIT' | 'INTERNAL_IGNORE';

export const DEFAULT_SNAPSHOT_BATCH_NUMBER = 'SIN-LOTE';

export function normalizeBatchNumber(raw?: string | null): string {
  const cleaned = raw?.trim();
  return (cleaned && cleaned.length > 0 ? cleaned : DEFAULT_SNAPSHOT_BATCH_NUMBER).slice(0, 80);
}

export interface SnapshotLedgerMovementShape {
  readonly warehouseId: string;
  readonly variantId: string;
  readonly batchId?: string | null;
  readonly batchNumber?: string | null;
  readonly movementType: InventoryMovementType;
  readonly quantity: number;
  readonly unitCost: number;
  readonly unitCostBs: number;
  readonly totalCostBs: number;
}

export interface PeriodBalanceState {
  readonly warehouseId: string;
  readonly variantId: string;
  readonly batchId?: string | null;
  readonly batchNumber: string;
  readonly layerUnitCostBs: number;
  readonly stock: number;
  readonly valueUsd: number;
  readonly valueBs: number;
  readonly lastUnitCostBs: number;
}

const ENTRY_TYPES = new Set<InventoryMovementType>([
  InventoryMovementType.ENTRY_INITIAL,
  InventoryMovementType.ENTRY_PURCHASE,
  InventoryMovementType.ENTRY_ADJUSTMENT,
  InventoryMovementType.ENTRY_RETURN,
  InventoryMovementType.QUARANTINE_OUT,
]);

const EXIT_TYPES = new Set<InventoryMovementType>([
  InventoryMovementType.QUARANTINE_IN,
  InventoryMovementType.EXIT_NURSING_APPLICATION,
  InventoryMovementType.EXIT_DISPENSATION,
  InventoryMovementType.EXIT_EVENTUALITY,
  InventoryMovementType.EXIT_ADJUSTMENT,
  InventoryMovementType.EXIT_EXPIRED,
]);

export function parseCaracasMonth(periodMonth: string): DateTime {
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw new InvalidDomainOperationException(
      `Período mensual inválido "${periodMonth}". Use formato YYYY-MM.`,
    );
  }
  const dt = DateTime.fromFormat(periodMonth, 'yyyy-MM', { zone: CARACAS_ZONE }).startOf('month');
  if (!dt.isValid) {
    throw new InvalidDomainOperationException(`Período mensual inválido "${periodMonth}".`);
  }
  return dt;
}

export function getCaracasMonthBounds(periodMonth: string): {
  readonly startAt: Date;
  readonly endExclusiveAt: Date;
} {
  const start = parseCaracasMonth(periodMonth);
  return {
    startAt: start.toJSDate(),
    endExclusiveAt: start.plus({ months: 1 }).toJSDate(),
  };
}

export function getPreviousPeriodMonth(periodMonth: string): string {
  return parseCaracasMonth(periodMonth).minus({ months: 1 }).toFormat('yyyy-MM');
}

export function getCurrentCaracasPeriodMonth(referenceDate?: Date): string {
  const dt = referenceDate
    ? DateTime.fromJSDate(referenceDate).setZone(CARACAS_ZONE)
    : getCaracasNow();
  return dt.toFormat('yyyy-MM');
}

export function getLatestClosedCaracasPeriodMonth(referenceDate?: Date): string {
  const current = getCurrentCaracasPeriodMonth(referenceDate);
  return getPreviousPeriodMonth(current);
}

export function getDateCaracasBounds(
  startDateIso: string,
  endDateIso: string,
): {
  readonly periodMonthOfStart: string;
  readonly monthStartAt: Date;
  readonly startAt: Date;
  readonly endExclusiveAt: Date;
} {
  const startDt = DateTime.fromISO(startDateIso, { zone: CARACAS_ZONE }).startOf('day');
  const endDt = DateTime.fromISO(endDateIso, { zone: CARACAS_ZONE }).startOf('day');
  if (!startDt.isValid || !endDt.isValid || startDt > endDt) {
    throw new InvalidDomainOperationException(
      `Rango de fechas inválido: ${startDateIso} a ${endDateIso}.`,
    );
  }
  return {
    periodMonthOfStart: startDt.toFormat('yyyy-MM'),
    monthStartAt: startDt.startOf('month').toJSDate(),
    startAt: startDt.toJSDate(),
    endExclusiveAt: endDt.plus({ days: 1 }).toJSDate(),
  };
}

export function listPeriodMonthsBetween(
  fromMonthInclusive: string,
  toMonthInclusive: string,
): string[] {
  const start = parseCaracasMonth(fromMonthInclusive);
  const end = parseCaracasMonth(toMonthInclusive);
  if (start > end) return [];

  const months: string[] = [];
  let cursor = start;
  for (let i = 0; i < 240 && cursor <= end; i += 1) {
    months.push(cursor.toFormat('yyyy-MM'));
    cursor = cursor.plus({ months: 1 });
  }
  return months;
}

/**
 * Clasifica un movimiento para libro mayor de inventario.
 * Cuando se audita un almacén específico, TRANSFER_IN/OUT afectan su saldo;
 * en vista global consolidada, los traslados internos tienen efecto neto 0 y se excluyen.
 */
export function classifyMovementForLedger(
  movementType: InventoryMovementType,
  scopedWarehouseId?: string,
): LedgerDirection {
  if (movementType === InventoryMovementType.TRANSFER_IN) {
    return scopedWarehouseId ? 'ENTRY' : 'INTERNAL_IGNORE';
  }
  if (movementType === InventoryMovementType.TRANSFER_OUT) {
    return scopedWarehouseId ? 'EXIT' : 'INTERNAL_IGNORE';
  }
  if (ENTRY_TYPES.has(movementType)) return 'ENTRY';
  if (EXIT_TYPES.has(movementType)) return 'EXIT';
  return 'INTERNAL_IGNORE';
}

export function buildCostLayerKey(
  variantId: string,
  batchNumber: string,
  layerUnitCostBs: number,
): string {
  return `${variantId}::${normalizeBatchNumber(batchNumber)}::${roundMoney(layerUnitCostBs).toFixed(2)}`;
}

export function buildSnapshotKey(
  warehouseId: string,
  variantId: string,
  batchNumber: string,
  layerUnitCostBs: number,
): string {
  return `${warehouseId}::${buildCostLayerKey(variantId, batchNumber, layerUnitCostBs)}`;
}

export function applyMovementsToOpeningState(
  openingRows: ReadonlyArray<PeriodBalanceState>,
  movements: ReadonlyArray<SnapshotLedgerMovementShape>,
  scopedWarehouseId?: string,
): Map<string, PeriodBalanceState> {
  const stateMap = new Map<string, PeriodBalanceState>();
  for (const row of openingRows) {
    const batchNumber = normalizeBatchNumber(row.batchNumber);
    const layerUnitCostBs = roundMoney(Number(row.layerUnitCostBs || 0));
    stateMap.set(buildSnapshotKey(row.warehouseId, row.variantId, batchNumber, layerUnitCostBs), {
      ...row,
      batchNumber,
      layerUnitCostBs,
    });
  }

  for (const mov of movements) {
    const direction = classifyMovementForLedger(mov.movementType, scopedWarehouseId);
    if (direction === 'INTERNAL_IGNORE') continue;

    const batchNumber = normalizeBatchNumber(mov.batchNumber);
    const layerUnitCostBs = roundMoney(Number(mov.unitCostBs || 0));
    const key = buildSnapshotKey(mov.warehouseId, mov.variantId, batchNumber, layerUnitCostBs);
    const current = stateMap.get(key) ?? {
      warehouseId: mov.warehouseId,
      variantId: mov.variantId,
      batchId: mov.batchId ?? null,
      batchNumber,
      layerUnitCostBs,
      stock: 0,
      valueUsd: 0,
      valueBs: 0,
      lastUnitCostBs: layerUnitCostBs,
    };

    const qty = roundQuantity(Number(mov.quantity));
    const movUsd = roundMoney(qty * Number(mov.unitCost));
    const movBs =
      Number(mov.totalCostBs) > 0
        ? roundMoney(Number(mov.totalCostBs))
        : computeTotalCostBs(qty, layerUnitCostBs);
    const sign = direction === 'ENTRY' ? 1 : -1;

    const nextStock = roundQuantity(Math.max(0, current.stock + sign * qty));
    const nextValueUsd =
      nextStock === 0 ? 0 : roundMoney(Math.max(0, current.valueUsd + sign * movUsd));
    const nextValueBs =
      nextStock === 0
        ? 0
        : layerUnitCostBs > 0
          ? computeTotalCostBs(nextStock, layerUnitCostBs)
          : roundMoney(Math.max(0, current.valueBs + sign * movBs));

    stateMap.set(key, {
      warehouseId: mov.warehouseId,
      variantId: mov.variantId,
      batchId: mov.batchId ?? current.batchId ?? null,
      batchNumber,
      layerUnitCostBs,
      stock: nextStock,
      valueUsd: nextValueUsd,
      valueBs: nextValueBs,
      lastUnitCostBs: layerUnitCostBs > 0 ? layerUnitCostBs : current.lastUnitCostBs,
    });
  }

  return stateMap;
}
