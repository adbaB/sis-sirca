import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import type { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { roundMoney, roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import { EventualityStatus } from '../entities/eventuality.entity';
import { ExtractionStatus } from '../entities/eventuality-extraction-detail.entity';

const DISPATCH_ALLOWED_STATUSES: ReadonlySet<EventualityStatus> = new Set([
  EventualityStatus.CLINIC_PROCESS,
  EventualityStatus.DOCTOR_QUEUE,
  EventualityStatus.SCHEDULED,
  EventualityStatus.WAITING_INVOICE,
  EventualityStatus.UNDER_ADMIN_REVIEW,
]);

export interface ResolveInventoryChargePricingParams {
  readonly unitCost: number;
  readonly variantSalePrice?: number | null;
  readonly appliedFactor: number;
  readonly isCoveredByPolicy: boolean;
  readonly quantity: number;
}

export interface InventoryChargePricingResult {
  readonly unitCost: number;
  readonly totalCost: number;
  readonly effectiveUnitPrice: number;
  readonly calculatedSalePrice: number;
  readonly coveredCharge: number;
}

export interface ComputeProportionalReturnParams {
  readonly detailQuantity: number;
  readonly alreadyReturned: number;
  readonly returnQuantity: number;
  readonly totalCost: number;
  readonly calculatedSalePrice: number;
  readonly isCoveredByPolicy?: boolean;
}

export interface ProportionalReturnResult {
  readonly nextReturnedQuantity: number;
  readonly remainingActiveQuantity: number;
  readonly isFullReturn: boolean;
  readonly nextStatus: ExtractionStatus;
  readonly returnedCost: number;
  readonly returnedSalePrice: number;
  readonly returnedCoverage: number;
  readonly nextTotalCost: number;
  readonly nextCalculatedSalePrice: number;
}

/**
 * Verifica que la eventualidad se encuentre en un estado operativo válido
 * para despachar o devolver insumos del inventario SIRCA.
 */
export function assertEventualityAllowsInventoryDispatch(status: EventualityStatus): void {
  if (!DISPATCH_ALLOWED_STATUSES.has(status)) {
    throw new InvalidDomainOperationException(
      `No se permite despachar ni devolver inventario SIRCA en una eventualidad con estado ${status}.`,
    );
  }
}

/**
 * Calcula costo, precio de venta efectivo y cargo cubierto por póliza
 * para un renglón despachado desde inventario SIRCA.
 */
export function resolveInventoryChargePricing(
  params: ResolveInventoryChargePricingParams,
): InventoryChargePricingResult {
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
 * Calcula los montos proporcionales a liberar y el saldo neto remanente
 * al devolver parcial o totalmente un renglón SIRCA_INVENTORY al almacén.
 */
export function computeProportionalReturnAmounts(
  params: ComputeProportionalReturnParams,
): ProportionalReturnResult {
  const detailQty = roundQuantity(Number(params.detailQuantity));
  const alreadyReturned = roundQuantity(Number(params.alreadyReturned || 0));
  const returnQty = roundQuantity(Number(params.returnQuantity));
  const activeQtyBefore = roundQuantity(detailQty - alreadyReturned);

  if (returnQty <= 0) {
    throw new InvalidDomainOperationException('La cantidad a devolver debe ser mayor que cero.');
  }
  if (returnQty > activeQtyBefore) {
    throw new InvalidDomainOperationException(
      `La cantidad a devolver (${returnQty}) supera la cantidad activa disponible (${activeQtyBefore}).`,
    );
  }

  const nextReturnedQuantity = roundQuantity(alreadyReturned + returnQty);
  const remainingActiveQuantity = roundQuantity(detailQty - nextReturnedQuantity);
  const isFullReturn = remainingActiveQuantity <= 0;
  const totalCost = roundMoney(Number(params.totalCost));
  const calculatedSalePrice = roundMoney(Number(params.calculatedSalePrice));

  if (isFullReturn) {
    const returnedCoverage = params.isCoveredByPolicy === false ? 0 : calculatedSalePrice;
    return {
      nextReturnedQuantity,
      remainingActiveQuantity: 0,
      isFullReturn: true,
      nextStatus: ExtractionStatus.REMOVED,
      returnedCost: totalCost,
      returnedSalePrice: calculatedSalePrice,
      returnedCoverage,
      nextTotalCost: totalCost,
      nextCalculatedSalePrice: calculatedSalePrice,
    };
  }

  const ratio = returnQty / activeQtyBefore;
  const returnedCost = roundMoney(totalCost * ratio);
  const returnedSalePrice = roundMoney(calculatedSalePrice * ratio);
  const returnedCoverage = params.isCoveredByPolicy === false ? 0 : returnedSalePrice;

  return {
    nextReturnedQuantity,
    remainingActiveQuantity,
    isFullReturn: false,
    nextStatus: ExtractionStatus.ADDED,
    returnedCost,
    returnedSalePrice,
    returnedCoverage,
    nextTotalCost: roundMoney(Math.max(0, totalCost - returnedCost)),
    nextCalculatedSalePrice: roundMoney(Math.max(0, calculatedSalePrice - returnedSalePrice)),
  };
}

/**
 * Construye el nombre descriptivo del insumo despachado desde inventario SIRCA.
 */
export function buildInventoryDetailDisplayName(
  productName: string | undefined,
  variant: Pick<InventoryProductVariant, 'sku' | 'concentration' | 'presentation' | 'sizeOrGauge'>,
): string {
  const label = [productName, variant.concentration, variant.presentation ?? variant.sizeOrGauge]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  return label || variant.sku;
}
