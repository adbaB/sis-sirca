import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException, InvalidDomainOperationException } from '../../common/exceptions';
import { RegisterBatchEntryDto, RegisterStockExitDto } from '../dto/inventory-stock.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovement, InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  type BoxConversionResult,
  convertBoxToMinimumUnit,
} from '../helpers/inventory-conversion.helper';
import {
  allocateFefoBatches,
  type FefoBatchAllocation,
  roundQuantity,
} from '../helpers/inventory-domain.helper';
import {
  buildBatchCreationPayload,
  buildBatchEntryDefaultNote,
  buildEntryMovementPayload,
  buildExitMovementPayload,
} from '../helpers/inventory-payload.helper';
import {
  computeInventoryKpiSummary,
  type InventoryKpiSummary,
} from '../helpers/inventory-search.helper';

export type { InventoryKpiSummary };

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
  ) {}

  @Transactional()
  async registerBatchEntry(
    dto: RegisterBatchEntryDto,
    userId?: string,
    movementType: InventoryMovementType = InventoryMovementType.ENTRY_PURCHASE,
  ): Promise<InventoryBatch> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const variant = await em.getRepository(InventoryProductVariant).findOne({
      where: { id: dto.variantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!variant) {
      throw new EntityNotFoundException('InventoryProductVariant', dto.variantId);
    }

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

    return this.persistBatchEntry(em, variant, dto, conversion, movementType, userId);
  }

  @Transactional()
  async registerStockExit(
    dto: RegisterStockExitDto,
    userId?: string,
  ): Promise<InventoryMovement[]> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const variant = await em.getRepository(InventoryProductVariant).findOne({
      where: { id: dto.variantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!variant) {
      throw new EntityNotFoundException('InventoryProductVariant', dto.variantId);
    }

    const batches = await this.loadTargetBatches(
      em.getRepository(InventoryBatch),
      variant.id,
      dto.batchId,
    );
    const allocations = allocateFefoBatches(batches, dto.quantity, {
      excludeExpired: dto.movementType !== InventoryMovementType.EXIT_EXPIRED,
    });

    const currentStock = roundQuantity(Number(variant.currentStock));
    const requested = roundQuantity(dto.quantity);
    if (currentStock < requested) {
      throw new InvalidDomainOperationException(
        `Stock insuficiente en la variante "${variant.sku}" (actual: ${currentStock}, solicitado: ${requested}).`,
      );
    }

    return this.applyExitAllocations(em, variant, batches, allocations, dto, userId);
  }

  async findBatches(variantId?: string): Promise<InventoryBatch[]> {
    return this.batchRepo.find({
      where: variantId ? { variantId } : undefined,
      relations: { variant: { product: true } },
      order: { expirationDate: 'ASC', createdAt: 'DESC' },
    });
  }

  async findMovements(variantId?: string): Promise<InventoryMovement[]> {
    return this.movementRepo.find({
      where: variantId ? { variantId } : undefined,
      relations: { variant: { product: true }, batch: true },
      order: { createdAt: 'DESC' },
      take: 250,
    });
  }

  async getKpiSummary(): Promise<InventoryKpiSummary> {
    const variants = await this.variantRepo.find({
      where: { isActive: true },
      relations: { product: true },
    });
    const activeBatches = await this.batchRepo.find({
      where: { status: InventoryBatchStatus.ACTIVE },
    });

    return computeInventoryKpiSummary(variants, activeBatches);
  }

  private async persistBatchEntry(
    em: EntityManager,
    variant: InventoryProductVariant,
    dto: RegisterBatchEntryDto,
    conversion: BoxConversionResult,
    movementType: InventoryMovementType,
    userId?: string,
  ): Promise<InventoryBatch> {
    const batchRepository = em.getRepository(InventoryBatch);
    const savedBatch = await batchRepository.save(
      batchRepository.create(buildBatchCreationPayload(variant.id, dto, conversion)),
    );

    const stockBefore = roundQuantity(Number(variant.currentStock));
    const stockAfter = roundQuantity(stockBefore + conversion.totalUnits);
    variant.currentStock = stockAfter;
    if (conversion.unitCost > 0) {
      variant.unitCost = conversion.unitCost;
    }
    await em.getRepository(InventoryProductVariant).save(variant);

    const reasonOrNotes = buildBatchEntryDefaultNote(dto, conversion, variant.unitOfMeasure);
    const movementRepository = em.getRepository(InventoryMovement);
    const entryParams = {
      variantId: variant.id,
      batchId: savedBatch.id,
      movementType,
      conversion,
      stockBefore,
      stockAfter,
      reasonOrNotes,
      userId,
    };
    await movementRepository.save(
      movementRepository.create(buildEntryMovementPayload(entryParams)),
    );
    return savedBatch;
  }

  private async applyExitAllocations(
    em: EntityManager,
    variant: InventoryProductVariant,
    batches: readonly InventoryBatch[],
    allocations: readonly FefoBatchAllocation[],
    dto: RegisterStockExitDto,
    userId?: string,
  ): Promise<InventoryMovement[]> {
    const batchRepository = em.getRepository(InventoryBatch);
    const movementRepository = em.getRepository(InventoryMovement);
    const batchById = new Map(batches.map((b) => [b.id, b]));
    let runningStock = roundQuantity(Number(variant.currentStock));
    const movements: InventoryMovement[] = [];

    for (const allocation of allocations) {
      const batch = batchById.get(allocation.batchId);
      if (!batch) continue;

      batch.availableQuantity = allocation.remainingInBatch;
      if (allocation.remainingInBatch <= 0) {
        batch.status = InventoryBatchStatus.DEPLETED;
      }
      await batchRepository.save(batch);

      const stockBefore = runningStock;
      runningStock = roundQuantity(runningStock - allocation.deductQuantity);
      const exitPayload = buildExitMovementPayload({
        variantId: variant.id,
        batchId: batch.id,
        allocation,
        stockBefore,
        stockAfter: runningStock,
        dto,
        userId,
      });
      movements.push(await movementRepository.save(movementRepository.create(exitPayload)));
    }

    variant.currentStock = runningStock;
    await em.getRepository(InventoryProductVariant).save(variant);
    return movements;
  }

  private async loadTargetBatches(
    batchRepository: Repository<InventoryBatch>,
    variantId: string,
    batchId?: string,
  ): Promise<InventoryBatch[]> {
    if (!batchId) {
      return batchRepository.find({
        where: { variantId, status: InventoryBatchStatus.ACTIVE },
        lock: { mode: 'pessimistic_write' },
      });
    }

    const single = await batchRepository.findOne({
      where: { id: batchId, variantId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!single) {
      throw new EntityNotFoundException('InventoryBatch', batchId);
    }
    if (single.status !== InventoryBatchStatus.ACTIVE) {
      throw new InvalidDomainOperationException(
        `El lote "${single.batchNumber}" no está activo (estado: ${single.status}).`,
      );
    }
    return [single];
  }
}
