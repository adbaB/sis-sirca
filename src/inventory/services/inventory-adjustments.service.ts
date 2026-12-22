import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { getCaracasNow } from '../../common/utils/date.util';
import {
  CreateInventoryAdjustmentDto,
  CreateInventoryAdjustmentItemDto,
} from '../dto/create-inventory-adjustment.dto';
import { QueryInventoryAdjustmentsDto } from '../dto/query-inventory-adjustments.dto';
import {
  InventoryAdjustmentDocument,
  InventoryAdjustmentReasonCategory,
} from '../entities/inventory-adjustment-document.entity';
import {
  InventoryAdjustmentDirection,
  InventoryAdjustmentItem,
} from '../entities/inventory-adjustment-item.entity';
import { InventoryBatch } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  type AdjustmentLineMetrics,
  computeAdjustmentLineMetrics,
  summarizeAdjustmentDocument,
} from '../helpers/inventory-adjustment.helper';
import {
  buildAdjustmentBatchPayload,
  buildAdjustmentDocPayload,
  buildAdjustmentEntryMovementPayload,
  buildAdjustmentItemFromMetrics,
  resolvePositiveAdjustmentPricing,
} from '../helpers/inventory-adjustment-payload.helper';
import { resolveEffectiveExchangeRateInTx } from '../helpers/inventory-bolivares-tx.helper';
import { allocateSequentialCode } from '../helpers/inventory-code-generator.helper';
import { roundQuantity } from '../helpers/inventory-domain.helper';
import {
  incrementBatchForPositiveAdjustment,
  lockVariantsInOrder,
  saveInventoryMovement,
} from '../helpers/inventory-stock-tx.helper';
import {
  computeVariantWarehouseStockInTx,
  resolveWarehouseInTx,
} from '../helpers/inventory-warehouse-tx.helper';
import {
  InventoryAdjustmentsQueryService,
  type PaginatedInventoryAdjustments,
} from './inventory-adjustments-query.service';
import { InventoryStockService } from './inventory-stock.service';

export type { PaginatedInventoryAdjustments };

@Injectable()
export class InventoryAdjustmentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stockService: InventoryStockService,
    private readonly queryService: InventoryAdjustmentsQueryService,
  ) {}

  @Transactional()
  async createAndApplyAdjustment(
    dto: CreateInventoryAdjustmentDto,
    userId: string,
  ): Promise<InventoryAdjustmentDocument> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const warehouse = await resolveWarehouseInTx(em, dto.warehouseId);
    const variantMap = await lockVariantsInOrder(
      em,
      dto.items.map((i) => i.variantId),
    );
    const year = getCaracasNow().year;
    const docTxRepo = em.getRepository(InventoryAdjustmentDocument);
    const docNum = await allocateSequentialCode(
      em,
      `INV_ADJ_${year}`,
      `AJU-${year}`,
      4,
      async (c) =>
        Boolean(await docTxRepo.findOne({ where: { documentNumber: c }, select: ['id'] })),
    );

    const doc = await docTxRepo.save(
      docTxRepo.create(
        buildAdjustmentDocPayload(
          docNum,
          warehouse.id,
          dto.reasonCategory,
          dto.reasonNotes,
          userId,
        ),
      ),
    );

    const docExchangeRate = await resolveEffectiveExchangeRateInTx(em);
    const persistedItems: InventoryAdjustmentItem[] = [];
    for (let idx = 0; idx < dto.items.length; idx += 1) {
      const lineDto = dto.items[idx];
      const variant = variantMap.get(lineDto.variantId)!;
      const theoreticalInWarehouse = await computeVariantWarehouseStockInTx(
        em,
        variant.id,
        warehouse.id,
      );
      const metrics = computeAdjustmentLineMetrics({
        direction: lineDto.direction,
        theoreticalStock: theoreticalInWarehouse,
        physicalStock: lineDto.physicalStock,
        explicitUnitCost: lineDto.unitCost,
        fallbackUnitCost: Number(variant.unitCost ?? 0),
      });
      const created =
        lineDto.direction === InventoryAdjustmentDirection.POSITIVE
          ? [
              await this.applyPositiveLine(
                em,
                doc,
                variant,
                lineDto,
                metrics,
                idx,
                dto.reasonNotes,
                userId,
                docExchangeRate,
              ),
            ]
          : await this.applyNegativeLine(
              em,
              doc,
              variantMap,
              variant,
              lineDto,
              metrics,
              dto,
              userId,
            );
      persistedItems.push(...created);
    }

    const summary = summarizeAdjustmentDocument(persistedItems);
    doc.totalPositiveUnits = summary.totalPositiveUnits;
    doc.totalNegativeUnits = summary.totalNegativeUnits;
    doc.netCostImpact = summary.netCostImpact;
    doc.netCostImpactBs = summary.netCostImpactBs;
    await docTxRepo.save(doc);

    return this.queryService.findOne(doc.id, em);
  }

  findAll(query: QueryInventoryAdjustmentsDto): Promise<PaginatedInventoryAdjustments> {
    return this.queryService.findAll(query);
  }

  findOne(id: string, em?: EntityManager): Promise<InventoryAdjustmentDocument> {
    return this.queryService.findOne(id, em);
  }

  private async applyPositiveLine(
    em: EntityManager,
    doc: InventoryAdjustmentDocument,
    variant: InventoryProductVariant,
    lineDto: CreateInventoryAdjustmentItemDto,
    metrics: AdjustmentLineMetrics,
    lineIndex: number,
    globalNotes: string,
    userId: string,
    docExchangeRate: number | null,
  ): Promise<InventoryAdjustmentItem> {
    const pricing = resolvePositiveAdjustmentPricing({
      lineDto,
      unitCost: metrics.unitCost,
      variantUnitCostBs: Number(variant.unitCostBs ?? 0),
      docExchangeRate,
    });
    const batchRepo = em.getRepository(InventoryBatch);
    const targetBatch = lineDto.batchId
      ? await incrementBatchForPositiveAdjustment(
          em,
          variant.id,
          lineDto.batchId,
          metrics.deltaQuantity,
          doc.warehouseId,
        )
      : await batchRepo.save(
          batchRepo.create(
            buildAdjustmentBatchPayload(
              variant.id,
              doc.warehouseId,
              doc.documentNumber,
              lineIndex,
              lineDto,
              metrics,
              pricing.unitCostBs,
              pricing.exchangeRate,
            ),
          ),
        );

    const effectiveUnitCostBs = lineDto.batchId
      ? Number(targetBatch.unitCostBs ?? variant.unitCostBs ?? 0)
      : pricing.unitCostBs;
    const effectiveRate = lineDto.batchId
      ? (targetBatch.exchangeRate ?? pricing.lineRate)
      : pricing.exchangeRate;

    const warehouseStockAfter = roundQuantity(metrics.theoreticalStock + metrics.deltaQuantity);
    variant.currentStock = roundQuantity(Number(variant.currentStock) + metrics.deltaQuantity);
    if (lineDto.unitCost !== undefined && lineDto.unitCost !== null && metrics.unitCost > 0) {
      variant.unitCost = metrics.unitCost;
    }
    if (
      effectiveUnitCostBs > 0 &&
      (lineDto.unitCost !== undefined || lineDto.unitCostBs !== undefined)
    ) {
      variant.unitCostBs = effectiveUnitCostBs;
    }
    await em.getRepository(InventoryProductVariant).save(variant);

    const savedMovement = await saveInventoryMovement(
      em,
      buildAdjustmentEntryMovementPayload({
        variantId: variant.id,
        batchId: targetBatch.id,
        warehouseId: doc.warehouseId,
        metrics,
        unitCostBs: effectiveUnitCostBs,
        exchangeRate: effectiveRate,
        stockAfter: warehouseStockAfter,
        documentNumber: doc.documentNumber,
        globalNotes,
        lineNotes: lineDto.notes,
        userId,
      }),
    );

    const itemTxRepo = em.getRepository(InventoryAdjustmentItem);
    return itemTxRepo.save(
      itemTxRepo.create(
        buildAdjustmentItemFromMetrics(
          doc.id,
          variant.id,
          targetBatch.id,
          metrics,
          savedMovement.id,
          lineDto.notes,
          undefined,
          undefined,
          effectiveUnitCostBs,
        ),
      ),
    );
  }

  private async applyNegativeLine(
    em: EntityManager,
    doc: InventoryAdjustmentDocument,
    variantMap: Map<string, InventoryProductVariant>,
    variant: InventoryProductVariant,
    lineDto: CreateInventoryAdjustmentItemDto,
    metrics: AdjustmentLineMetrics,
    dto: CreateInventoryAdjustmentDto,
    userId: string,
  ): Promise<InventoryAdjustmentItem[]> {
    const excludeExpired = !(
      dto.reasonCategory === InventoryAdjustmentReasonCategory.EXPIRATION_WRITE_OFF &&
      Boolean(lineDto.batchId)
    );
    const deduction = await this.stockService.deductStockFefoWithinTransaction(em, {
      variantId: variant.id,
      warehouseId: doc.warehouseId,
      batchId: lineDto.batchId,
      quantity: metrics.deltaQuantity,
      movementType: InventoryMovementType.EXIT_ADJUSTMENT,
      reasonOrNotes: lineDto.notes ?? `${doc.documentNumber}: ${dto.reasonNotes}`,
      userId,
      excludeExpired,
    });
    variantMap.set(variant.id, deduction.variant);

    const itemTxRepo = em.getRepository(InventoryAdjustmentItem);
    const created: InventoryAdjustmentItem[] = [];
    for (const movement of deduction.movements) {
      const itemPayload = buildAdjustmentItemFromMetrics(
        doc.id,
        variant.id,
        movement.batchId ?? null,
        metrics,
        movement.id,
        lineDto.notes,
        Number(movement.quantity),
        Number(movement.unitCost),
        Number(movement.unitCostBs ?? 0),
      );
      created.push(await itemTxRepo.save(itemTxRepo.create(itemPayload)));
    }
    return created;
  }
}
