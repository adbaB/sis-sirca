import { formatDateES } from '../../common/utils/date.util';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import {
  KardexMovementInput,
  KardexReportRow,
  KardexReportSummary,
} from '../interfaces/inventory-consolidated-report.interface';

interface MovementMeta {
  readonly label: string;
  readonly direction: 'ENTRADA' | 'SALIDA';
  readonly bucket:
    | 'entry'
    | 'exit'
    | 'return'
    | 'adjustmentIn'
    | 'adjustmentOut'
    | 'quarantineIn'
    | 'quarantineOut';
}

export const MOVEMENT_TYPE_META: Record<InventoryMovementType, MovementMeta> = {
  [InventoryMovementType.ENTRY_INITIAL]: {
    label: 'Entrada Inicial',
    direction: 'ENTRADA',
    bucket: 'entry',
  },
  [InventoryMovementType.ENTRY_PURCHASE]: {
    label: 'Compra / Ingreso',
    direction: 'ENTRADA',
    bucket: 'entry',
  },
  [InventoryMovementType.ENTRY_ADJUSTMENT]: {
    label: 'Ajuste de Entrada',
    direction: 'ENTRADA',
    bucket: 'adjustmentIn',
  },
  [InventoryMovementType.ENTRY_RETURN]: {
    label: 'Devolución / Reverso',
    direction: 'ENTRADA',
    bucket: 'return',
  },
  [InventoryMovementType.QUARANTINE_OUT]: {
    label: 'Liberación Cuarentena',
    direction: 'ENTRADA',
    bucket: 'quarantineOut',
  },
  [InventoryMovementType.QUARANTINE_IN]: {
    label: 'Pase a Cuarentena',
    direction: 'SALIDA',
    bucket: 'quarantineIn',
  },
  [InventoryMovementType.TRANSFER_OUT]: {
    label: 'Transferencia Salida',
    direction: 'SALIDA',
    bucket: 'exit',
  },
  [InventoryMovementType.TRANSFER_IN]: {
    label: 'Transferencia Entrada',
    direction: 'ENTRADA',
    bucket: 'entry',
  },
  [InventoryMovementType.EXIT_NURSING_APPLICATION]: {
    label: 'Aplicación Enfermería',
    direction: 'SALIDA',
    bucket: 'exit',
  },
  [InventoryMovementType.EXIT_DISPENSATION]: {
    label: 'Dispensación Personal',
    direction: 'SALIDA',
    bucket: 'exit',
  },
  [InventoryMovementType.EXIT_EVENTUALITY]: {
    label: 'Consumo Eventualidad',
    direction: 'SALIDA',
    bucket: 'exit',
  },
  [InventoryMovementType.EXIT_ADJUSTMENT]: {
    label: 'Ajuste de Salida',
    direction: 'SALIDA',
    bucket: 'adjustmentOut',
  },
  [InventoryMovementType.EXIT_EXPIRED]: {
    label: 'Baja por Vencimiento',
    direction: 'SALIDA',
    bucket: 'exit',
  },
};

const roundMoney = (v: number): number => Math.round((v + Number.EPSILON) * 100) / 100;
const roundQty = (v: number): number => Math.round((v + Number.EPSILON) * 1000) / 1000;

export function buildKardexReportRows(movements: readonly KardexMovementInput[]): {
  readonly rows: readonly KardexReportRow[];
  readonly summary: KardexReportSummary;
} {
  const countByType: Record<InventoryMovementType, number> = {
    ENTRY_INITIAL: 0,
    ENTRY_PURCHASE: 0,
    ENTRY_ADJUSTMENT: 0,
    ENTRY_RETURN: 0,
    QUARANTINE_IN: 0,
    QUARANTINE_OUT: 0,
    TRANSFER_OUT: 0,
    TRANSFER_IN: 0,
    EXIT_NURSING_APPLICATION: 0,
    EXIT_DISPENSATION: 0,
    EXIT_EVENTUALITY: 0,
    EXIT_ADJUSTMENT: 0,
    EXIT_EXPIRED: 0,
  };

  let totalEntriesQty = 0;
  let totalExitsQty = 0;
  let totalReturnsQty = 0;
  let totalAdjustmentsInQty = 0;
  let totalAdjustmentsOutQty = 0;
  let totalQuarantineInQty = 0;
  let totalQuarantineOutQty = 0;
  let totalEntriesCost = 0;
  let totalExitsCost = 0;

  const rows: KardexReportRow[] = movements.map((m) => {
    const meta = MOVEMENT_TYPE_META[m.movementType];
    const qty = roundQty(m.quantity);
    const totalCost = roundMoney(qty * m.unitCost);
    countByType[m.movementType] += 1;
    if (meta.direction === 'ENTRADA') {
      totalEntriesQty = roundQty(totalEntriesQty + qty);
      totalEntriesCost = roundMoney(totalEntriesCost + totalCost);
    } else {
      totalExitsQty = roundQty(totalExitsQty + qty);
      totalExitsCost = roundMoney(totalExitsCost + totalCost);
    }
    if (meta.bucket === 'return') totalReturnsQty = roundQty(totalReturnsQty + qty);
    if (meta.bucket === 'adjustmentIn')
      totalAdjustmentsInQty = roundQty(totalAdjustmentsInQty + qty);
    if (meta.bucket === 'adjustmentOut')
      totalAdjustmentsOutQty = roundQty(totalAdjustmentsOutQty + qty);
    if (meta.bucket === 'quarantineIn') totalQuarantineInQty = roundQty(totalQuarantineInQty + qty);
    if (meta.bucket === 'quarantineOut')
      totalQuarantineOutQty = roundQty(totalQuarantineOutQty + qty);

    return {
      id: m.id,
      dateFormatted: formatDateES(m.createdAt, 'dd/MM/yyyy HH:mm'),
      warehouseName: m.warehouseName || '-',
      movementType: m.movementType,
      movementTypeLabel: meta.label,
      direction: meta.direction,
      sku: m.sku,
      productName: m.productName,
      batchNumber: m.batchNumber || '-',
      quantity: qty,
      stockBefore: roundQty(m.stockBefore),
      stockAfter: roundQty(m.stockAfter),
      unitCost: roundMoney(m.unitCost),
      totalCost,
      reasonOrNotes: m.reasonOrNotes || '-',
    };
  });

  return {
    rows,
    summary: {
      totalMovements: rows.length,
      totalEntriesQty,
      totalExitsQty,
      totalReturnsQty,
      totalAdjustmentsInQty,
      totalAdjustmentsOutQty,
      totalQuarantineInQty,
      totalQuarantineOutQty,
      totalEntriesCost,
      totalExitsCost,
      countByType,
    },
  };
}
