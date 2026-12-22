import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { InvalidDomainOperationException } from '../../common/exceptions';
import { getCaracasNow } from '../../common/utils/date.util';
import {
  CreateInventoryTransferDto,
  CreateInventoryTransferItemDto,
} from '../dto/create-inventory-transfer.dto';
import { QueryInventoryTransfersDto } from '../dto/query-inventory-transfers.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryTransfer } from '../entities/inventory-transfer.entity';
import { InventoryTransferItem } from '../entities/inventory-transfer-item.entity';
import { findMatchingBatchInTx } from '../helpers/inventory-batch-operations.helper';
import { allocateSequentialCode } from '../helpers/inventory-code-generator.helper';
import { computeTotalCostBs } from '../helpers/inventory-bolivares.helper';
import { allocateFefoBatches, roundMoney, roundQuantity } from '../helpers/inventory-domain.helper';
import {
  loadTargetBatchesForExit,
  lockVariantsInOrder,
  saveInventoryMovement,
} from '../helpers/inventory-stock-tx.helper';
import {
  buildTransferBatchClonePayload,
  summarizeTransferItems,
  validateTransferRequest,
} from '../helpers/inventory-transfer.helper';
import {
  computeVariantWarehouseStockInTx,
  resolveWarehouseInTx,
} from '../helpers/inventory-warehouse-tx.helper';
import {
  InventoryTransfersQueryService,
  type PaginatedInventoryTransfers,
} from './inventory-transfers-query.service';

export type { PaginatedInventoryTransfers };

@Injectable()
export class InventoryTransfersService {
  private readonly logger = new Logger(InventoryTransfersService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queryService: InventoryTransfersQueryService,
  ) {}

  findAll(query: QueryInventoryTransfersDto): Promise<PaginatedInventoryTransfers> {
    return this.queryService.findAll(query);
  }

  findOne(id: string, em?: EntityManager): Promise<InventoryTransfer> {
    return this.queryService.findOne(id, em);
  }

  @Transactional()
  async executeTransfer(
    dto: CreateInventoryTransferDto,
    userId: string,
  ): Promise<InventoryTransfer> {
    validateTransferRequest(dto);
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const sourceWh = await resolveWarehouseInTx(em, dto.sourceWarehouseId);
    const destWh = await resolveWarehouseInTx(em, dto.destinationWarehouseId);
    const variantMap = await lockVariantsInOrder(
      em,
      dto.items.map((i) => i.variantId),
    );

    const year = getCaracasNow().year;
    const transferRepo = em.getRepository(InventoryTransfer);
    const transferNumber = await allocateSequentialCode(
      em,
      `INV_TRF_${year}`,
      `TRF-${year}`,
      4,
      async (c) =>
        Boolean(await transferRepo.findOne({ where: { transferNumber: c }, select: ['id'] })),
    );

    const transfer = await transferRepo.save(
      transferRepo.create({
        transferNumber,
        sourceWarehouseId: sourceWh.id,
        destinationWarehouseId: destWh.id,
        transferDate: new Date(),
        notes: dto.notes ?? null,
        totalUnits: 0,
        totalCost: 0,
        totalCostBs: 0,
        performedByUserId: userId,
      }),
    );

    const persistedItems: InventoryTransferItem[] = [];
    for (const line of dto.items) {
      const variant = variantMap.get(line.variantId)!;
      const created = await this.transferVariantLineInTx(em, {
        transfer,
        sourceWarehouseId: sourceWh.id,
        destinationWarehouseId: destWh.id,
        sourceWarehouseName: sourceWh.name,
        destinationWarehouseName: destWh.name,
        variantSku: variant.sku,
        line,
        userId,
      });
      persistedItems.push(...created);
    }

    const summary = summarizeTransferItems(
      persistedItems.map((i) => ({
        quantity: Number(i.quantity),
        unitCost: Number(i.unitCost),
        unitCostBs: Number(i.unitCostBs ?? 0),
      })),
    );
    transfer.totalUnits = summary.totalUnits;
    transfer.totalCost = summary.totalCost;
    transfer.totalCostBs = summary.totalCostBs;
    await transferRepo.save(transfer);

    this.logger.log(
      `Transferencia ejecutada transferId=${transfer.id} sourceWarehouseId=${sourceWh.id} destinationWarehouseId=${destWh.id} items=${persistedItems.length}`,
    );
    return this.queryService.findOne(transfer.id, em);
  }

  private async transferVariantLineInTx(
    em: EntityManager,
    params: {
      readonly transfer: InventoryTransfer;
      readonly sourceWarehouseId: string;
      readonly destinationWarehouseId: string;
      readonly sourceWarehouseName: string;
      readonly destinationWarehouseName: string;
      readonly variantSku: string;
      readonly line: CreateInventoryTransferItemDto;
      readonly userId: string;
    },
  ): Promise<InventoryTransferItem[]> {
    const {
      transfer,
      sourceWarehouseId,
      destinationWarehouseId,
      sourceWarehouseName,
      destinationWarehouseName,
      variantSku,
      line,
      userId,
    } = params;
    const batchRepo = em.getRepository(InventoryBatch);
    const sourceBatches = await loadTargetBatchesForExit(
      batchRepo,
      line.variantId,
      line.sourceBatchId,
      sourceWarehouseId,
    );
    let srcWhStock = await computeVariantWarehouseStockInTx(em, line.variantId, sourceWarehouseId);
    const requested = roundQuantity(Number(line.quantity));
    if (srcWhStock < requested) {
      throw new InvalidDomainOperationException(
        `Stock insuficiente en "${sourceWarehouseName}" para "${variantSku}" (disponible: ${srcWhStock}, solicitado: ${requested}).`,
      );
    }

    const allocations = allocateFefoBatches(sourceBatches, requested, { excludeExpired: true });
    let dstWhStock = await computeVariantWarehouseStockInTx(
      em,
      line.variantId,
      destinationWarehouseId,
    );
    const srcById = new Map(sourceBatches.map((b) => [b.id, b]));
    const itemRepo = em.getRepository(InventoryTransferItem);
    const created: InventoryTransferItem[] = [];

    for (const allocation of allocations) {
      const srcBatch = srcById.get(allocation.batchId)!;
      srcBatch.availableQuantity = allocation.remainingInBatch;
      if (allocation.remainingInBatch <= 0) srcBatch.status = InventoryBatchStatus.DEPLETED;
      await batchRepo.save(srcBatch);

      const srcBefore = srcWhStock;
      srcWhStock = roundQuantity(Math.max(0, srcWhStock - allocation.deductQuantity));
      const batchUnitCostBs = roundMoney(Number(srcBatch.unitCostBs ?? 0));
      const batchTotalCostBs = computeTotalCostBs(allocation.deductQuantity, batchUnitCostBs);
      const outMov = await saveInventoryMovement(em, {
        variantId: line.variantId,
        batchId: srcBatch.id,
        warehouseId: sourceWarehouseId,
        transferId: transfer.id,
        movementType: InventoryMovementType.TRANSFER_OUT,
        quantity: allocation.deductQuantity,
        stockBefore: srcBefore,
        stockAfter: srcWhStock,
        unitCost: roundMoney(Number(srcBatch.unitCost)),
        unitCostBs: batchUnitCostBs,
        totalCostBs: batchTotalCostBs,
        exchangeRate: srcBatch.exchangeRate ?? null,
        performedByUserId: userId,
        reasonOrNotes:
          line.notes ?? `Traslado ${transfer.transferNumber} hacia ${destinationWarehouseName}`,
      });

      const dstBatch = await this.upsertDestinationBatchInTx(
        em,
        srcBatch,
        destinationWarehouseId,
        allocation.deductQuantity,
      );
      const dstBefore = dstWhStock;
      dstWhStock = roundQuantity(dstWhStock + allocation.deductQuantity);
      const inMov = await saveInventoryMovement(em, {
        variantId: line.variantId,
        batchId: dstBatch.id,
        warehouseId: destinationWarehouseId,
        transferId: transfer.id,
        movementType: InventoryMovementType.TRANSFER_IN,
        quantity: allocation.deductQuantity,
        stockBefore: dstBefore,
        stockAfter: dstWhStock,
        unitCost: roundMoney(Number(srcBatch.unitCost)),
        unitCostBs: batchUnitCostBs,
        totalCostBs: batchTotalCostBs,
        exchangeRate: srcBatch.exchangeRate ?? null,
        performedByUserId: userId,
        reasonOrNotes:
          line.notes ?? `Recepción ${transfer.transferNumber} desde ${sourceWarehouseName}`,
      });

      created.push(
        await itemRepo.save(
          itemRepo.create({
            transferId: transfer.id,
            variantId: line.variantId,
            sourceBatchId: srcBatch.id,
            destinationBatchId: dstBatch.id,
            quantity: allocation.deductQuantity,
            unitCost: roundMoney(Number(srcBatch.unitCost)),
            unitCostBs: batchUnitCostBs,
            outMovementId: outMov.id,
            inMovementId: inMov.id,
            notes: line.notes ?? null,
          }),
        ),
      );
    }
    return created;
  }

  private async upsertDestinationBatchInTx(
    em: EntityManager,
    sourceBatch: InventoryBatch,
    destinationWarehouseId: string,
    quantity: number,
  ): Promise<InventoryBatch> {
    const batchRepo = em.getRepository(InventoryBatch);
    const existing = await findMatchingBatchInTx(
      em,
      sourceBatch.variantId,
      sourceBatch.batchNumber,
      destinationWarehouseId,
    );
    if (existing) {
      if (existing.status === InventoryBatchStatus.EXPIRED) {
        throw new InvalidDomainOperationException(
          `El lote "${existing.batchNumber}" en el almacén destino está marcado como VENCIDO y no puede recibir traslado.`,
        );
      }
      existing.initialQuantity = roundQuantity(Number(existing.initialQuantity) + quantity);
      existing.availableQuantity = roundQuantity(Number(existing.availableQuantity) + quantity);
      if (existing.status === InventoryBatchStatus.DEPLETED && existing.availableQuantity > 0) {
        existing.status = InventoryBatchStatus.ACTIVE;
      }
      if (Number(sourceBatch.unitCostBs ?? 0) > 0 && Number(existing.unitCostBs ?? 0) === 0) {
        existing.unitCostBs = roundMoney(Number(sourceBatch.unitCostBs));
        existing.exchangeRate = sourceBatch.exchangeRate ?? existing.exchangeRate ?? null;
      }
      return batchRepo.save(existing);
    }

    return batchRepo.save(
      batchRepo.create(
        buildTransferBatchClonePayload(sourceBatch, destinationWarehouseId, quantity),
      ),
    );
  }
}
