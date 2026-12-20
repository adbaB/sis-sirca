import { formatDateES } from '../../common/utils/date.util';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { computeTotalCostBs } from '../../inventory/helpers/inventory-bolivares.helper';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import {
  buildCostLayerKey,
  classifyMovementForLedger,
  normalizeBatchNumber,
  type PeriodBalanceState,
} from '../../inventory/helpers/inventory-period-snapshot.helper';
import type {
  InventoryValuationBsMovementDetail,
  InventoryValuationBsSummary,
  InventoryValuationBsVariantRow,
} from '../interfaces/inventory-valuation-bs-report.interface';
import {
  finalizeArt177RowsAndSummary,
  resolveVariantCode,
  type MutableLayerAccumulator,
  type ValuationBsVariantInput,
} from './inventory-valuation-bs-summary.helper';

export type { ValuationBsVariantInput };

export interface ValuationBsMovementInput {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly variantId: string;
  readonly batchNumber: string;
  readonly movementType: InventoryMovementType;
  readonly quantity: number;
  readonly unitCost: number;
  readonly unitCostBs: number;
  readonly totalCostBs: number;
  readonly exchangeRate: number | null;
  readonly reasonOrNotes: string;
  readonly createdAt: Date;
}

function getOrInitLayerAcc(
  map: Map<string, MutableLayerAccumulator>,
  variantId: string,
  batchNumber: string,
  layerUnitCostBs: number,
): MutableLayerAccumulator {
  const normBatch = normalizeBatchNumber(batchNumber);
  const normCost = roundMoney(layerUnitCostBs);
  const key = buildCostLayerKey(variantId, normBatch, normCost);
  let acc = map.get(key);
  if (!acc) {
    acc = {
      variantId,
      batchNumber: normBatch,
      layerUnitCostBs: normCost,
      openingStock: 0,
      openingValueUsd: 0,
      openingValueBs: 0,
      entriesQty: 0,
      entriesValueUsd: 0,
      entriesValueBs: 0,
      exitsQty: 0,
      exitsValueUsd: 0,
      exitsValueBs: 0,
    };
    map.set(key, acc);
  }
  return acc;
}

function resolveMovementAmounts(mov: ValuationBsMovementInput): {
  qty: number;
  usd: number;
  unitBs: number;
  bs: number;
} {
  const qty = roundQuantity(Number(mov.quantity || 0));
  const usd = roundMoney(qty * Number(mov.unitCost || 0));
  const unitBs = roundMoney(Number(mov.unitCostBs || 0));
  const bs =
    Number(mov.totalCostBs || 0) > 0
      ? roundMoney(Number(mov.totalCostBs))
      : computeTotalCostBs(qty, unitBs);
  return { qty, usd, unitBs, bs };
}

export function buildInventoryValuationBsReport(params: {
  readonly variants: readonly ValuationBsVariantInput[];
  readonly openingSnapshots: readonly PeriodBalanceState[];
  readonly deltaMovements: readonly ValuationBsMovementInput[];
  readonly periodMovements: readonly ValuationBsMovementInput[];
  readonly scopedWarehouseId?: string;
}): {
  readonly rows: InventoryValuationBsVariantRow[];
  readonly movementDetails: InventoryValuationBsMovementDetail[];
  readonly summary: InventoryValuationBsSummary;
} {
  const variantById = new Map(params.variants.map((v) => [v.id, v]));
  const accMap = new Map<string, MutableLayerAccumulator>();

  for (const snap of params.openingSnapshots) {
    if (!variantById.has(snap.variantId)) continue;
    const layerCost = roundMoney(Number(snap.layerUnitCostBs || snap.lastUnitCostBs || 0));
    const acc = getOrInitLayerAcc(accMap, snap.variantId, snap.batchNumber, layerCost);
    acc.openingStock = roundQuantity(acc.openingStock + Number(snap.stock || 0));
    acc.openingValueUsd = roundMoney(acc.openingValueUsd + Number(snap.valueUsd || 0));
    acc.openingValueBs =
      acc.openingStock === 0
        ? 0
        : layerCost > 0
          ? computeTotalCostBs(acc.openingStock, layerCost)
          : roundMoney(acc.openingValueBs + Number(snap.valueBs || 0));
  }

  for (const mov of params.deltaMovements) {
    if (!variantById.has(mov.variantId)) continue;
    const direction = classifyMovementForLedger(mov.movementType, params.scopedWarehouseId);
    if (direction === 'INTERNAL_IGNORE') continue;
    const { qty, usd, unitBs, bs } = resolveMovementAmounts(mov);
    const acc = getOrInitLayerAcc(accMap, mov.variantId, mov.batchNumber, unitBs);
    const sign = direction === 'ENTRY' ? 1 : -1;
    acc.openingStock = roundQuantity(Math.max(0, acc.openingStock + sign * qty));
    acc.openingValueUsd =
      acc.openingStock === 0 ? 0 : roundMoney(Math.max(0, acc.openingValueUsd + sign * usd));
    acc.openingValueBs =
      acc.openingStock === 0
        ? 0
        : acc.layerUnitCostBs > 0
          ? computeTotalCostBs(acc.openingStock, acc.layerUnitCostBs)
          : roundMoney(Math.max(0, acc.openingValueBs + sign * bs));
  }

  const movementDetails: InventoryValuationBsMovementDetail[] = [];
  for (const mov of params.periodMovements) {
    const variant = variantById.get(mov.variantId);
    if (!variant) continue;
    const direction = classifyMovementForLedger(mov.movementType, params.scopedWarehouseId);
    const { qty, usd, unitBs, bs } = resolveMovementAmounts(mov);
    const code = resolveVariantCode(variant);

    if (direction === 'ENTRY' || direction === 'EXIT') {
      const acc = getOrInitLayerAcc(accMap, mov.variantId, mov.batchNumber, unitBs);
      if (direction === 'ENTRY') {
        acc.entriesQty = roundQuantity(acc.entriesQty + qty);
        acc.entriesValueUsd = roundMoney(acc.entriesValueUsd + usd);
        acc.entriesValueBs = roundMoney(acc.entriesValueBs + bs);
      } else {
        acc.exitsQty = roundQuantity(acc.exitsQty + qty);
        acc.exitsValueUsd = roundMoney(acc.exitsValueUsd + usd);
        acc.exitsValueBs = roundMoney(acc.exitsValueBs + bs);
      }
    }

    movementDetails.push({
      movementId: mov.id,
      dateFormatted: formatDateES(mov.createdAt, 'dd/MM/yyyy HH:mm'),
      warehouseName: mov.warehouseName,
      code,
      sku: variant.sku,
      productName: variant.productName,
      batchNumber: normalizeBatchNumber(mov.batchNumber),
      movementType: mov.movementType,
      direction,
      directionLabel:
        direction === 'ENTRY' ? 'Entrada' : direction === 'EXIT' ? 'Salida' : 'Traslado Interno',
      quantity: qty,
      unitCostBs: unitBs,
      totalCostBs: bs,
      exchangeRate: mov.exchangeRate,
      reasonOrNotes: mov.reasonOrNotes,
    });
  }

  const { rows, summary } = finalizeArt177RowsAndSummary(accMap.values(), variantById);
  return { rows, movementDetails, summary };
}
