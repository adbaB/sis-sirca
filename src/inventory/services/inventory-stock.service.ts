import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException, InvalidDomainOperationException } from '../../common/exceptions';
import { RegisterBatchEntryDto, RegisterStockExitDto } from '../dto/inventory-stock.dto';
import { UpdateBatchQuantityDto } from '../dto/update-batch-quantity.dto';
import { UpdateBatchStatusDto } from '../dto/update-batch-status.dto';
import { InventoryBatch } from '../entities/inventory-batch.entity';
import { InventoryMovement, InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { evaluateBatchStatusTransition } from '../helpers/inventory-adjustment.helper';
import { buildBatchStatusMovementPayload } from '../helpers/inventory-adjustment-payload.helper';
import {
  applyBatchReloadMutation,
  buildBatchQuantityEditMovementPayload,
  computeBatchQuantityEditPlan,
  findMatchingBatchInTx,
} from '../helpers/inventory-batch-operations.helper';
import { convertBoxToMinimumUnit } from '../helpers/inventory-conversion.helper';
import { allocateFefoBatches, roundMoney, roundQuantity } from '../helpers/inventory-domain.helper';
import {
  buildBatchCreationPayload,
  buildBatchEntryDefaultNote,
  buildEntryMovementPayload,
  type DeductStockFefoParams,
  type DeductStockFefoResult,
} from '../helpers/inventory-payload.helper';
import {
  applyExitAllocationsInTx,
  loadTargetBatchesForExit,
  lockVariantOrThrow,
  resolveAndValidateStaffExitTargetInTx,
  saveInventoryMovement,
} from '../helpers/inventory-stock-tx.helper';
import { StaffDispensationService } from './staff-dispensation.service';

export type { DeductStockFefoParams, DeductStockFefoResult };

@Injectable()
export class InventoryStockService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    @InjectRepository(InventoryBatch)
    private readonly batchRepo: Repository<InventoryBatch>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
    @Optional()
    private readonly staffDispensationService?: StaffDispensationService,
  ) {}

  @Transactional()
  async registerBatchEntry(
    dto: RegisterBatchEntryDto,
    userId?: string,
    movementType: InventoryMovementType = InventoryMovementType.ENTRY_PURCHASE,
  ): Promise<InventoryBatch> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const variant = await lockVariantOrThrow(em, dto.variantId);
    const conversion = convertBoxToMinimumUnit({
      boxesCount: dto.boxesCount,
      unitsPerBox: dto.unitsPerBox ?? variant.unitsPerBox ?? 1,
      costPerBox: dto.costPerBox,
      directQuantity: dto.quantity,
      directUnitCost: dto.unitCost ?? Number(variant.unitCost ?? 0),
    });
    if (conversion.totalUnits <= 0) {
      throw new InvalidDomainOperationException(
        'Debe especificar la cantidad o el número de cajas (> 0) para registrar el lote.',
      );
    }

    const batchRepo = em.getRepository(InventoryBatch);
    const existingBatch = await findMatchingBatchInTx(em, variant.id, dto.batchNumber);
    const savedBatch = existingBatch
      ? await batchRepo.save(applyBatchReloadMutation(existingBatch, dto, conversion))
      : await batchRepo.save(
          batchRepo.create(buildBatchCreationPayload(variant.id, dto, conversion)),
        );
    const stockBefore = roundQuantity(Number(variant.currentStock));
    const stockAfter = roundQuantity(stockBefore + conversion.totalUnits);
    variant.currentStock = stockAfter;
    if (conversion.unitCost > 0) variant.unitCost = conversion.unitCost;
    await em.getRepository(InventoryProductVariant).save(variant);

    const baseNote = buildBatchEntryDefaultNote(dto, conversion, variant.unitOfMeasure);
    const reasonOrNotes = existingBatch ? `Recarga a lote existente: ${baseNote}` : baseNote;
    await saveInventoryMovement(
      em,
      buildEntryMovementPayload({
        variantId: variant.id,
        batchId: savedBatch.id,
        movementType,
        conversion,
        stockBefore,
        stockAfter,
        reasonOrNotes,
        userId,
      }),
    );
    return savedBatch;
  }

  @Transactional()
  async registerStockExit(
    dto: RegisterStockExitDto,
    userId?: string,
  ): Promise<InventoryMovement[]> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const staffTarget = await resolveAndValidateStaffExitTargetInTx(
      em,
      this.staffDispensationService,
      dto,
      userId,
    );
    const result = await this.deductStockFefoWithinTransaction(em, {
      variantId: dto.variantId,
      batchId: dto.batchId,
      movementType: dto.movementType,
      quantity: dto.quantity,
      eventualityId: dto.eventualityId,
      reasonOrNotes: dto.reasonOrNotes,
      userId,
      excludeExpired: dto.movementType !== InventoryMovementType.EXIT_EXPIRED,
    });
    if (staffTarget && this.staffDispensationService) {
      await this.staffDispensationService.recordDispensation(em, {
        contractId: staffTarget.contractId,
        contractPersonId: staffTarget.contractPersonId,
        eventualityId: staffTarget.eventualityId,
        inventoryMovementId: result.movements[0]?.id ?? null,
        metadata: dto.staffDispensation,
        createdByUserId: userId!,
      });
    }
    return result.movements;
  }

  @Transactional()
  async deductStockFefoWithinTransaction(
    em: EntityManager | undefined,
    params: DeductStockFefoParams,
  ): Promise<DeductStockFefoResult> {
    const manager = em ?? resolveQueryRunner(undefined, this.dataSource).manager;
    const variant = await lockVariantOrThrow(manager, params.variantId);
    const batches = await loadTargetBatchesForExit(
      manager.getRepository(InventoryBatch),
      variant.id,
      params.batchId,
    );
    const allocations = allocateFefoBatches(batches, params.quantity, {
      excludeExpired: params.excludeExpired ?? true,
    });

    const currentStock = roundQuantity(Number(variant.currentStock));
    const requested = roundQuantity(params.quantity);
    if (currentStock < requested) {
      throw new InvalidDomainOperationException(
        `Stock insuficiente en la variante "${variant.sku}" (actual: ${currentStock}, solicitado: ${requested}).`,
      );
    }

    const movements = await applyExitAllocationsInTx(
      manager,
      variant,
      batches,
      allocations,
      params,
    );
    const totalCost = roundMoney(
      allocations.reduce((sum, a) => sum + roundMoney(a.deductQuantity * a.unitCost), 0),
    );
    return {
      variant,
      movements,
      weightedUnitCost: requested > 0 ? roundMoney(totalCost / requested) : 0,
      totalCost,
    };
  }

  @Transactional()
  async updateBatchStatus(
    batchId: string,
    dto: UpdateBatchStatusDto,
    userId?: string,
  ): Promise<InventoryBatch> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const batchRepo = em.getRepository(InventoryBatch);
    const meta = await batchRepo.findOne({ where: { id: batchId }, select: ['id', 'variantId'] });
    if (!meta) throw new EntityNotFoundException('InventoryBatch', batchId);

    const variant = await lockVariantOrThrow(em, meta.variantId);
    const batch = await batchRepo.findOne({
      where: { id: batchId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!batch) throw new EntityNotFoundException('InventoryBatch', batchId);

    const plan = evaluateBatchStatusTransition({
      currentStatus: batch.status,
      targetStatus: dto.status,
      availableQuantity: batch.availableQuantity,
      currentVariantStock: variant.currentStock,
      expirationDate: batch.expirationDate,
    });
    batch.status = plan.nextBatchStatus;
    batch.availableQuantity = plan.nextBatchAvailableQuantity;
    variant.currentStock = plan.stockAfter;
    await batchRepo.save(batch);
    await em.getRepository(InventoryProductVariant).save(variant);

    if (plan.movementQuantity > 0) {
      await saveInventoryMovement(
        em,
        buildBatchStatusMovementPayload({
          variantId: variant.id,
          batchId: batch.id,
          batchUnitCost: batch.unitCost,
          plan,
          reason: dto.reason,
          userId,
        }),
      );
    }
    return batch;
  }

  @Transactional()
  async updateBatchQuantity(
    batchId: string,
    dto: UpdateBatchQuantityDto,
    userId?: string,
  ): Promise<InventoryBatch> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const batchRepo = em.getRepository(InventoryBatch);
    const meta = await batchRepo.findOne({ where: { id: batchId }, select: ['id', 'variantId'] });
    if (!meta) throw new EntityNotFoundException('InventoryBatch', batchId);

    const variant = await lockVariantOrThrow(em, meta.variantId);
    const batch = await batchRepo.findOne({
      where: { id: batchId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!batch) throw new EntityNotFoundException('InventoryBatch', batchId);

    const stockBefore = roundQuantity(Number(variant.currentStock));
    const plan = computeBatchQuantityEditPlan(batch, stockBefore, dto.newAvailableQuantity);
    if (!plan.changed) return batch;

    batch.availableQuantity = plan.targetQty;
    batch.initialQuantity = plan.newInitialQuantity;
    batch.status = plan.newStatus;
    variant.currentStock = plan.newVariantStock;
    await batchRepo.save(batch);
    await em.getRepository(InventoryProductVariant).save(variant);

    await saveInventoryMovement(
      em,
      buildBatchQuantityEditMovementPayload({
        variantId: variant.id,
        batchId: batch.id,
        batchNumber: batch.batchNumber,
        unitCost: batch.unitCost,
        stockBefore,
        plan,
        reason: dto.reason,
        userId,
      }),
    );
    return batch;
  }
}
