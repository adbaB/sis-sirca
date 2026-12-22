import { InvalidDomainOperationException } from '../../common/exceptions';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { roundMoney, roundQuantity } from './inventory-domain.helper';

export interface TransferItemRequestInput {
  readonly variantId: string;
  readonly sourceBatchId?: string;
  readonly quantity: number;
  readonly notes?: string;
}

export interface TransferRequestInput {
  readonly sourceWarehouseId: string;
  readonly destinationWarehouseId: string;
  readonly items: readonly TransferItemRequestInput[];
}

export interface TransferSourceBatchShape {
  readonly variantId: string;
  readonly batchNumber: string;
  readonly commercialBrand?: string | null;
  readonly manufacturer?: string | null;
  readonly expirationDate?: Date | string | null;
  readonly unitCost: number;
  readonly unitCostBs?: number | null;
  readonly exchangeRate?: number | null;
  readonly supplierName?: string | null;
  readonly invoiceReference?: string | null;
}

/**
 * Valida las invariantes de entrada de una solicitud de transferencia entre almacenes.
 */
export function validateTransferRequest(dto: TransferRequestInput): void {
  if (!dto.sourceWarehouseId || !dto.destinationWarehouseId) {
    throw new InvalidDomainOperationException(
      'Debe especificar tanto el almacén origen como el almacén destino.',
    );
  }
  if (dto.sourceWarehouseId === dto.destinationWarehouseId) {
    throw new InvalidDomainOperationException(
      'El almacén origen y el almacén destino deben ser distintos.',
    );
  }
  if (!dto.items || dto.items.length === 0) {
    throw new InvalidDomainOperationException(
      'La transferencia debe incluir al menos un ítem de inventario.',
    );
  }

  const seenKeys = new Set<string>();
  for (let i = 0; i < dto.items.length; i += 1) {
    const item = dto.items[i];
    if (roundQuantity(Number(item.quantity)) <= 0) {
      throw new InvalidDomainOperationException(
        `La cantidad en el renglón #${i + 1} debe ser mayor que cero.`,
      );
    }
    const key = `${item.variantId}::${item.sourceBatchId ?? 'AUTO'}`;
    if (seenKeys.has(key)) {
      throw new InvalidDomainOperationException(
        `Existen líneas duplicadas para la misma variante/lote en el renglón #${i + 1}. Unifique la cantidad en una sola línea.`,
      );
    }
    seenKeys.add(key);
  }
}

/**
 * Construye el payload para clonar un lote en el almacén destino preservando metadatos y costo.
 */
export function buildTransferBatchClonePayload(
  sourceBatch: TransferSourceBatchShape,
  destinationWarehouseId: string,
  quantity: number,
) {
  const qty = roundQuantity(quantity);
  return {
    variantId: sourceBatch.variantId,
    warehouseId: destinationWarehouseId,
    batchNumber: sourceBatch.batchNumber,
    commercialBrand: sourceBatch.commercialBrand ?? null,
    manufacturer: sourceBatch.manufacturer ?? null,
    expirationDate: sourceBatch.expirationDate ?? null,
    initialQuantity: qty,
    availableQuantity: qty,
    unitCost: roundMoney(Number(sourceBatch.unitCost)),
    unitCostBs: roundMoney(Number(sourceBatch.unitCostBs ?? 0)),
    exchangeRate: sourceBatch.exchangeRate ?? null,
    supplierName: sourceBatch.supplierName ?? null,
    invoiceReference: sourceBatch.invoiceReference ?? null,
    status: InventoryBatchStatus.ACTIVE,
  };
}

/**
 * Calcula los totales agregados de unidades y costo de una transferencia.
 */
export function summarizeTransferItems(
  items: ReadonlyArray<{
    readonly quantity: number;
    readonly unitCost: number;
    readonly unitCostBs?: number;
  }>,
): { readonly totalUnits: number; readonly totalCost: number; readonly totalCostBs: number } {
  let totalUnits = 0;
  let totalCost = 0;
  let totalCostBs = 0;
  for (const item of items) {
    const qty = roundQuantity(Number(item.quantity));
    const cost = roundMoney(qty * Number(item.unitCost));
    const costBs = roundMoney(qty * Number(item.unitCostBs ?? 0));
    totalUnits = roundQuantity(totalUnits + qty);
    totalCost = roundMoney(totalCost + cost);
    totalCostBs = roundMoney(totalCostBs + costBs);
  }
  return { totalUnits, totalCost, totalCostBs };
}
