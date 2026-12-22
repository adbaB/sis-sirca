import {
  ConsumptionCategory,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';

export interface FixedChargeSnapshotInput {
  readonly category: ConsumptionCategory;
  readonly itemName: string;
  readonly quantity: number;
  readonly unitCost: number;
  readonly medicalServiceId?: string | null;
}

export interface FixedChargeExtractionPayload {
  readonly eventualityId: string;
  readonly medicalServiceId: string | null;
  readonly category: ConsumptionCategory;
  readonly itemName: string;
  readonly quantity: number;
  readonly unitCost: number;
  readonly totalCost: number;
  readonly calculatedSalePrice: number;
  readonly status: ExtractionStatus;
  readonly sourceType: ExtractionSourceType;
}

export interface FixedChargeBuildResult {
  readonly payloads: FixedChargeExtractionPayload[];
  readonly totalFixedCost: number;
  readonly totalFixedSalePrice: number;
}

function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}

export function calculateFixedChargeLineTotal(quantity: number, unitCost: number): number {
  return roundMoney(Number(quantity) * Number(unitCost));
}

export function summarizeFixedChargesCost(
  charges: readonly Pick<FixedChargeSnapshotInput, 'quantity' | 'unitCost'>[],
): number {
  if (charges.length === 0) return 0;
  const sum = charges.reduce(
    (acc, charge) => acc + calculateFixedChargeLineTotal(charge.quantity, charge.unitCost),
    0,
  );
  return roundMoney(sum);
}

export function buildFixedChargeExtractionPayloads(
  eventualityId: string,
  charges: readonly FixedChargeSnapshotInput[],
  appliedFactor: number,
): FixedChargeBuildResult {
  if (charges.length === 0) {
    return {
      payloads: [],
      totalFixedCost: 0,
      totalFixedSalePrice: 0,
    };
  }

  const factor = Number(appliedFactor);
  let totalFixedCost = 0;
  let totalFixedSalePrice = 0;

  const payloads: FixedChargeExtractionPayload[] = charges.map((charge) => {
    const qty = Number(charge.quantity);
    const unit = Number(charge.unitCost);
    const lineTotal = calculateFixedChargeLineTotal(qty, unit);
    const salePrice = roundMoney(lineTotal * factor);

    totalFixedCost += lineTotal;
    totalFixedSalePrice += salePrice;

    return {
      eventualityId,
      medicalServiceId: charge.medicalServiceId ?? null,
      category: charge.category,
      itemName: charge.itemName,
      quantity: qty,
      unitCost: unit,
      totalCost: lineTotal,
      calculatedSalePrice: salePrice,
      status: ExtractionStatus.ADDED,
      sourceType: ExtractionSourceType.FIXED_CHARGE,
    };
  });

  return {
    payloads,
    totalFixedCost: roundMoney(totalFixedCost),
    totalFixedSalePrice: roundMoney(totalFixedSalePrice),
  };
}
