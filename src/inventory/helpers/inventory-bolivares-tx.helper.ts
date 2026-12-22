import { EntityManager, LessThanOrEqual } from 'typeorm';
import { formatToISODateString } from '../../common/utils/date.util';
import { ExchangeRate } from '../../exchange-rate/entities/Exchange-rate.entity';
import type { UpdateInventoryVariantDto } from '../dto/update-inventory-variant.dto';
import type { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { convertBoxToMinimumUnit, type BoxConversionResult } from './inventory-conversion.helper';
import { resolveBolivaresCost, type ResolvedBolivaresCost } from './inventory-bolivares.helper';
import { roundMoney } from './inventory-domain.helper';

export interface BatchEntryBolivaresDtoShape {
  readonly unitCost?: number;
  readonly costPerBox?: number;
  readonly unitCostBs?: number;
  readonly costPerBoxBs?: number;
  readonly exchangeRate?: number;
}

/**
 * Obtiene la tasa de cambio USD -> Bs vigente para una fecha en la transacción en curso,
 * tolerando mocks parciales de EntityManager en tests unitarios sin tasa configurada.
 */
export async function resolveLatestExchangeRateInTx(
  em: EntityManager,
  referenceDate: Date = new Date(),
): Promise<number | null> {
  try {
    const repo = em.getRepository?.(ExchangeRate);
    if (!repo || typeof repo.findOne !== 'function') {
      return null;
    }

    const dateStr = formatToISODateString(referenceDate);
    const rateRow = dateStr
      ? await repo.findOne({
          where: { date: LessThanOrEqual(dateStr as unknown as Date) },
          order: { date: 'DESC' },
        })
      : await repo.findOne({
          where: {},
          order: { date: 'DESC' },
        });

    const parsed = Number(rateRow?.rateUsd ?? 0);
    return Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(4)) : null;
  } catch {
    return null;
  }
}

/**
 * Resuelve la tasa efectiva usando primero un valor explícito del DTO y luego la tasa BCV en BD.
 */
export async function resolveEffectiveExchangeRateInTx(
  em: EntityManager,
  explicitRate?: number | null,
  referenceDate?: Date,
): Promise<number | null> {
  if (explicitRate !== undefined && explicitRate !== null) {
    const parsed = Number(explicitRate);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Number(parsed.toFixed(4));
    }
  }
  return resolveLatestExchangeRateInTx(em, referenceDate);
}

/**
 * Resuelve el costo USD/Bs y tasa BCV para un ingreso de lote (compra, carga inicial o recarga).
 */
export async function resolveBatchEntryBolivaresInTx(
  em: EntityManager,
  dto: BatchEntryBolivaresDtoShape,
  conversion: BoxConversionResult,
  fallbackVariantCostBs?: number | null,
): Promise<ResolvedBolivaresCost> {
  const rate = await resolveEffectiveExchangeRateInTx(em, dto.exchangeRate);
  const resolved = resolveBolivaresCost({
    unitCostUsd: conversion.unitCost,
    unitCostBs: dto.unitCostBs,
    costPerBoxBs: dto.costPerBoxBs,
    unitsPerBox: conversion.unitsPerBox,
    exchangeRate: rate,
  });
  if (
    resolved.unitCostBs === 0 &&
    dto.unitCostBs === undefined &&
    dto.costPerBoxBs === undefined &&
    Number(fallbackVariantCostBs ?? 0) > 0
  ) {
    return {
      unitCostUsd: resolved.unitCostUsd,
      unitCostBs: Number(fallbackVariantCostBs),
      exchangeRate: resolved.exchangeRate,
    };
  }
  return resolved;
}

/**
 * Actualiza costos (USD/Bs) y precios de venta (USD/Bs) de una variante existente.
 */
export async function applyVariantPricingUpdateInTx(
  em: EntityManager,
  variant: InventoryProductVariant,
  dto: UpdateInventoryVariantDto,
): Promise<void> {
  if (dto.boxCost !== undefined || dto.unitCost !== undefined || dto.unitCostBs !== undefined) {
    const nextUsd = convertBoxToMinimumUnit({
      unitsPerBox: variant.unitsPerBox,
      costPerBox: dto.boxCost,
      directUnitCost: dto.unitCost ?? variant.unitCost,
    }).unitCost;
    const rate = await resolveEffectiveExchangeRateInTx(em, dto.exchangeRate);
    const resolvedCost = resolveBolivaresCost({
      unitCostUsd: nextUsd,
      unitCostBs: dto.unitCostBs,
      exchangeRate: rate,
    });
    variant.unitCost = resolvedCost.unitCostUsd;
    variant.unitCostBs = resolvedCost.unitCostBs;
  }

  if (dto.salePrice !== undefined) {
    variant.salePrice = dto.salePrice === null ? null : roundMoney(dto.salePrice);
    if (dto.salePriceBs === undefined) {
      if (variant.salePrice === null) {
        variant.salePriceBs = null;
      } else {
        const rate = await resolveEffectiveExchangeRateInTx(em, dto.exchangeRate);
        if (rate) variant.salePriceBs = roundMoney(variant.salePrice * rate);
      }
    }
  }

  if (dto.salePriceBs !== undefined) {
    variant.salePriceBs = dto.salePriceBs === null ? null : roundMoney(dto.salePriceBs);
  }
}
