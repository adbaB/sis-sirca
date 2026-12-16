import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { InvalidDomainOperationException } from '../../common/exceptions';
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
  lockVariantOrThrow,
  resolveAndValidateStaffExitTargetInTx,
  saveInventoryMovement,
} from '../helpers/inventory-stock-tx.helper';
import {
  computeVariantWarehouseStockInTx,
  lockBatchWithVariantInTx,
  resolveCapableWarehouseInTx,
  resolveDeductionWarehouseAndBatchesInTx,
  resolveWarehouseInTx,
} from '../helpers/inventory-warehouse-tx.helper';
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
    const warehouse = await resolveWarehouseInTx(em, dto.warehouseId);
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

    const whStockBefore = await computeVariantWarehouseStockInTx(em, variant.id, warehouse.id);
    const whStockAfter = roundQuantity(whStockBefore + conversion.totalUnits);
    const batchRepo = em.getRepository(InventoryBatch);
    const existingBatch = await findMatchingBatchInTx(
      em,
      variant.id,
      dto.batchNumber,
      warehouse.id,
    );
    const savedBatch = existingBatch
      ? await batchRepo.save(applyBatchReloadMutation(existingBatch, dto, conversion))
      : await batchRepo.save(
          batchRepo.create(buildBatchCreationPayload(variant.id, dto, conversion, warehouse.id)),
        );

    variant.currentStock = roundQuantity(Number(variant.currentStock) + conversion.totalUnits);
    if (conversion.unitCost > 0) variant.unitCost = conversion.unitCost;
    await em.getRepository(InventoryProductVariant).save(variant);

    const baseNote = buildBatchEntryDefaultNote(dto, conversion, variant.unitOfMeasure);
    const reasonOrNotes = existingBatch ? `Recarga a lote existente: ${baseNote}` : baseNote;
    await saveInventoryMovement(
      em,
      buildEntryMovementPayload({
        variantId: variant.id,
        batchId: savedBatch.id,
        warehouseId: warehouse.id,
        movementType,
        conversion,
        stockBefore: whStockBefore,
        stockAfter: whStockAfter,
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
    const requiresDispatch =
      dto.movementType === InventoryMovementType.EXIT_EVENTUALITY ||
      dto.movementType === InventoryMovementType.EXIT_DISPENSATION;
    const resolvedWarehouse = requiresDispatch
      ? await resolveCapableWarehouseInTx(em, 'DISPATCH', dto.warehouseId)
      : dto.warehouseId || !dto.batchId
        ? await resolveWarehouseInTx(em, dto.warehouseId)
        : undefined;

    const staffTarget = await resolveAndValidateStaffExitTargetInTx(
      em,
      this.staffDispensationService,
      dto,
      userId,
    );
    const result = await this.deductStockFefoWithinTransaction(em, {
      variantId: dto.variantId,
      warehouseId: resolvedWarehouse?.id,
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
    const { warehouseId, warehouseStockBefore, batches } =
      await resolveDeductionWarehouseAndBatchesInTx(
        manager,
        variant.id,
        params.warehouseId,
        params.batchId,
      );

    const requested = roundQuantity(params.quantity);
    if (
      warehouseStockBefore < requested ||
      roundQuantity(Number(variant.currentStock)) < requested
    ) {
      throw new InvalidDomainOperationException(
        `Stock insuficiente en el almacén para la variante "${variant.sku}" (disponible: ${warehouseStockBefore}, solicitado: ${requested}).`,
      );
    }

    const allocations = allocateFefoBatches(batches, params.quantity, {
      excludeExpired: params.excludeExpired ?? true,
    });
    const movements = await applyExitAllocationsInTx(manager, variant, batches, allocations, {
      ...params,
      warehouseId,
      warehouseStockBefore,
    });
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
    const { variant, batch, warehouseStockBefore } = await lockBatchWithVariantInTx(em, batchId);
    const plan = evaluateBatchStatusTransition({
      currentStatus: batch.status,
      targetStatus: dto.status,
      availableQuantity: batch.availableQuantity,
      currentVariantStock: variant.currentStock,
      expirationDate: batch.expirationDate,
    });
    const whStockAfter = roundQuantity(
      Math.max(0, warehouseStockBefore + roundQuantity(plan.stockAfter - plan.stockBefore)),
    );

    batch.status = plan.nextBatchStatus;
    batch.availableQuantity = plan.nextBatchAvailableQuantity;
    variant.currentStock = plan.stockAfter;
    await em.getRepository(InventoryBatch).save(batch);
    await em.getRepository(InventoryProductVariant).save(variant);

    if (plan.movementQuantity > 0) {
      await saveInventoryMovement(
        em,
        buildBatchStatusMovementPayload({
          variantId: variant.id,
          batchId: batch.id,
          warehouseId: batch.warehouseId,
          batchUnitCost: batch.unitCost,
          plan,
          stockBefore: warehouseStockBefore,
          stockAfter: whStockAfter,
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
    const { variant, batch, warehouseStockBefore } = await lockBatchWithVariantInTx(em, batchId);
    const plan = computeBatchQuantityEditPlan(
      batch,
      roundQuantity(Number(variant.currentStock)),
      dto.newAvailableQuantity,
    );
    if (!plan.changed) return batch;

    const whStockAfter = roundQuantity(Math.max(0, warehouseStockBefore + plan.delta));
    batch.availableQuantity = plan.targetQty;
    batch.initialQuantity = plan.newInitialQuantity;
    batch.status = plan.newStatus;
    variant.currentStock = plan.newVariantStock;
    await em.getRepository(InventoryBatch).save(batch);
    await em.getRepository(InventoryProductVariant).save(variant);

    await saveInventoryMovement(
      em,
      buildBatchQuantityEditMovementPayload({
        variantId: variant.id,
        batchId: batch.id,
        warehouseId: batch.warehouseId,
        batchNumber: batch.batchNumber,
        unitCost: batch.unitCost,
        stockBefore: warehouseStockBefore,
        stockAfter: whStockAfter,
        plan,
        reason: dto.reason,
        userId,
      }),
    );
    return batch;
  }
}
