import { UpdateExtractionItemDto } from '../dto/update-extraction-details.dto';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { MovementCategory } from '../entities/eventuality-movement.entity';

export interface MovementPayload {
  readonly eventualityId: string;
  readonly coveragePeriodId: string;
  readonly category: MovementCategory;
  readonly description: string;
  readonly costAmount: number;
  readonly coverageDeductedAmount: number;
  readonly consumesLimit: boolean;
}

/**
 * Suma los costos activos por categoría de insumo/servicio.
 */
export function sumExtractionCostsByCategory(items: readonly EventualityExtractionDetail[]) {
  const sumCat = (cat: ConsumptionCategory) =>
    items.filter((i) => i.category === cat).reduce((acc, i) => acc + Number(i.totalCost), 0);
  const medCost = sumCat(ConsumptionCategory.MEDICAMENTO);
  const matCost = sumCat(ConsumptionCategory.MATERIAL);
  const servCost = sumCat(ConsumptionCategory.SERVICIO);
  return {
    medCost,
    matCost,
    servCost,
    totalCost: Number((medCost + matCost + servCost).toFixed(2)),
  };
}

/**
 * Construye los movimientos consolidados aplicando etiquetas por tipo ("Hospitalización",
 * "Estudio", "Emergencia") y distribuyendo el monto tope sin superar `cappedCoverage`.
 */
export function buildMovementPayloads(
  eventuality: Pick<Eventuality, 'id' | 'type' | 'claimNumber' | 'coveragePeriodId'>,
  totals: {
    medCost: number;
    matCost: number;
    servCost: number;
    totalCost: number;
    factor: number;
    requiredCoverage: number;
    cappedCoverage: number;
  },
): MovementPayload[] {
  const typeLabel =
    eventuality.type === EventualityType.HOSPITALIZATION
      ? 'Hospitalización'
      : eventuality.type === EventualityType.STUDY
        ? 'Estudio'
        : 'Emergencia';

  const specs: Array<{ category: MovementCategory; cost: number; desc: string }> = [
    {
      category: MovementCategory.MEDICAMENTO,
      cost: totals.medCost,
      desc: `Consumo de Medicamentos - ${typeLabel} (${eventuality.claimNumber})`,
    },
    {
      category: MovementCategory.MATERIAL,
      cost: totals.matCost,
      desc: `Consumo de Materiales e Insumos - ${typeLabel} (${eventuality.claimNumber})`,
    },
    {
      category: MovementCategory.SERVICIO,
      cost: totals.servCost,
      desc: `Servicios y Atención de ${typeLabel} (${eventuality.claimNumber})`,
    },
  ].filter((s) => s.cost > 0);

  if (specs.length === 0 && totals.totalCost > 0) {
    specs.push({
      category: MovementCategory.FACTURA_GLOBAL,
      cost: totals.totalCost,
      desc: `Liquidación de ${typeLabel} (${eventuality.claimNumber})`,
    });
  }
  if (specs.length === 0) return [];

  const ratio = totals.requiredCoverage > 0 ? totals.cappedCoverage / totals.requiredCoverage : 1;
  let allocated = 0;
  return specs.map((spec, idx) => {
    const isLast = idx === specs.length - 1;
    const rawCov = Number((spec.cost * totals.factor * ratio).toFixed(2));
    const remainingCap = Math.max(0, Number((totals.cappedCoverage - allocated).toFixed(2)));
    const covAmount = isLast ? remainingCap : Math.min(rawCov, remainingCap);
    allocated = Number((allocated + covAmount).toFixed(2));
    return {
      eventualityId: eventuality.id,
      coveragePeriodId: eventuality.coveragePeriodId,
      category: spec.category,
      description: spec.desc,
      costAmount: Number(spec.cost.toFixed(2)),
      coverageDeductedAmount: covAmount,
      consumesLimit: false,
    };
  });
}

/**
 * Calcula los renglones actualizados de hoja de consumo preservando metadata previa
 * (`cutoffDate`, `sourceFileUrl`, `medicalServiceId`) y conversión USD/Bs.
 */
export function buildUpdatedExtractionPayloads(
  eventuality: Pick<
    Eventuality,
    'id' | 'appliedExchangeRate' | 'consumptionCurrency' | 'appliedFactor'
  >,
  items: readonly UpdateExtractionItemDto[],
  prevById: ReadonlyMap<string, EventualityExtractionDetail>,
) {
  const effectiveRate =
    eventuality.appliedExchangeRate && Number(eventuality.appliedExchangeRate) > 0
      ? Number(eventuality.appliedExchangeRate)
      : null;

  let newTotalCost = 0;
  const payloads = items.map((it) => {
    const prev = it.id ? prevById.get(it.id) : undefined;
    let unitCostBs =
      it.unitCostBs !== undefined && it.unitCostBs !== null ? Number(it.unitCostBs) : null;
    let totalCostBs = unitCostBs !== null ? Number((it.quantity * unitCostBs).toFixed(2)) : null;
    let unitCostUsd = it.unitCost !== undefined ? Number(it.unitCost) : 0;
    let lineTotal = Number((it.quantity * unitCostUsd).toFixed(2));

    if (unitCostBs !== null && effectiveRate) {
      unitCostUsd = Number((unitCostBs / effectiveRate).toFixed(2));
      lineTotal = Number((totalCostBs! / effectiveRate).toFixed(2));
    } else if (unitCostBs === null && eventuality.consumptionCurrency === 'Bs' && effectiveRate) {
      unitCostBs = Number((unitCostUsd * effectiveRate).toFixed(2));
      totalCostBs = Number((lineTotal * effectiveRate).toFixed(2));
    }

    const itemStatus = it.status ?? ExtractionStatus.EDITED;
    if (itemStatus !== ExtractionStatus.REMOVED) newTotalCost += lineTotal;

    return {
      eventualityId: eventuality.id,
      itemName: it.itemName,
      quantity: it.quantity,
      unitCost: unitCostUsd,
      totalCost: lineTotal,
      unitCostBs,
      totalCostBs,
      calculatedSalePrice: Number((lineTotal * Number(eventuality.appliedFactor)).toFixed(2)),
      category: it.category,
      status: itemStatus,
      sourceType:
        prev?.sourceType ??
        (it.sourceType === ExtractionSourceType.OCR ||
        it.sourceType === ExtractionSourceType.FIXED_CHARGE
          ? it.sourceType
          : ExtractionSourceType.MANUAL),
      cutoffDate:
        it.cutoffDate !== undefined
          ? it.cutoffDate
            ? new Date(it.cutoffDate)
            : null
          : (prev?.cutoffDate ?? null),
      sourceFileUrl:
        it.sourceFileUrl !== undefined ? it.sourceFileUrl : (prev?.sourceFileUrl ?? null),
      medicalServiceId:
        it.medicalServiceId !== undefined ? it.medicalServiceId : (prev?.medicalServiceId ?? null),
    };
  });

  return { payloads, newTotalCost: Number(newTotalCost.toFixed(2)) };
}

/**
 * Resume los renglones existentes provenientes de Inventario SIRCA para preservarlos intactos
 * al editar la hoja de consumo y sumarlos al costo y cobertura total de la eventualidad.
 */
export function summarizePreservedSircaItems(prevItems: readonly EventualityExtractionDetail[]) {
  const sircaItems = prevItems.filter((p) => p.sourceType === ExtractionSourceType.SIRCA_INVENTORY);
  const sircaIds = new Set(sircaItems.map((p) => p.id));
  const nonSircaItems = prevItems.filter(
    (p) => p.sourceType !== ExtractionSourceType.SIRCA_INVENTORY,
  );
  const activeSircaItems = sircaItems.filter((p) => p.status !== ExtractionStatus.REMOVED);
  const sircaTotalCost = Number(
    activeSircaItems.reduce((acc, item) => acc + Number(item.totalCost || 0), 0).toFixed(2),
  );
  const sircaCoverage = Number(
    activeSircaItems
      .reduce((acc, item) => {
        if (item.inventoryVariant?.product?.isCoveredByPolicy === false) return acc;
        return acc + Number(item.calculatedSalePrice || 0);
      }, 0)
      .toFixed(2),
  );

  return {
    sircaItems,
    sircaIds,
    nonSircaItems,
    sircaTotalCost,
    sircaCoverage,
  };
}
