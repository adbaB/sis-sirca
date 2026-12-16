import { EntityManager, Repository } from 'typeorm';
import { EntityNotFoundException, InvalidDomainOperationException } from '../../common/exceptions';
import { RegisterStockExitDto } from '../dto/inventory-stock.dto';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { type FefoBatchAllocation, roundQuantity } from './inventory-domain.helper';
import { buildExitMovementPayload, type DeductStockFefoParams } from './inventory-payload.helper';
import {
  requiresStaffDispensationMetadata,
  validateStaffDispensationMetadata,
} from './staff-dispensation.helper';
import type {
  ResolvedStaffDispensationTarget,
  StaffDispensationService,
} from '../services/staff-dispensation.service';

export async function lockVariantOrThrow(
  em: EntityManager,
  variantId: string,
): Promise<InventoryProductVariant> {
  const variant = await em.getRepository(InventoryProductVariant).findOne({
    where: { id: variantId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!variant) {
    throw new EntityNotFoundException('InventoryProductVariant', variantId);
  }
  return variant;
}

export async function lockVariantsInOrder(
  em: EntityManager,
  variantIds: readonly string[],
): Promise<Map<string, InventoryProductVariant>> {
  const sortedIds = Array.from(new Set(variantIds)).sort((a, b) => a.localeCompare(b));
  const map = new Map<string, InventoryProductVariant>();
  for (const variantId of sortedIds) {
    map.set(variantId, await lockVariantOrThrow(em, variantId));
  }
  return map;
}

export async function loadTargetBatchesForExit(
  batchRepository: Repository<InventoryBatch>,
  variantId: string,
  batchId?: string,
  warehouseId?: string,
): Promise<InventoryBatch[]> {
  if (!batchId) {
    return batchRepository.find({
      where: {
        variantId,
        status: InventoryBatchStatus.ACTIVE,
        ...(warehouseId ? { warehouseId } : {}),
      },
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
  if (warehouseId && single.warehouseId !== warehouseId) {
    throw new InvalidDomainOperationException(
      `El lote "${single.batchNumber}" no pertenece al almacén seleccionado.`,
    );
  }
  if (single.status !== InventoryBatchStatus.ACTIVE) {
    throw new InvalidDomainOperationException(
      `El lote "${single.batchNumber}" no está activo (estado: ${single.status}).`,
    );
  }
  return [single];
}

export async function saveInventoryMovement(
  em: EntityManager,
  payload: Partial<InventoryMovement>,
): Promise<InventoryMovement> {
  const repo = em.getRepository(InventoryMovement);
  return repo.save(repo.create(payload));
}

export async function applyExitAllocationsInTx(
  em: EntityManager,
  variant: InventoryProductVariant,
  batches: readonly InventoryBatch[],
  allocations: readonly FefoBatchAllocation[],
  params: DeductStockFefoParams & {
    readonly warehouseId: string;
    readonly warehouseStockBefore?: number;
  },
): Promise<InventoryMovement[]> {
  const batchRepo = em.getRepository(InventoryBatch);
  const batchById = new Map(batches.map((b) => [b.id, b]));
  let runningGlobalStock = roundQuantity(Number(variant.currentStock));
  let runningWarehouseStock = roundQuantity(
    params.warehouseStockBefore ??
      batches.reduce((sum, b) => sum + Number(b.availableQuantity || 0), 0),
  );
  const movements: InventoryMovement[] = [];

  for (const allocation of allocations) {
    const batch = batchById.get(allocation.batchId);
    if (!batch) continue;
    batch.availableQuantity = allocation.remainingInBatch;
    if (allocation.remainingInBatch <= 0) batch.status = InventoryBatchStatus.DEPLETED;
    await batchRepo.save(batch);

    const stockBefore = runningWarehouseStock;
    runningWarehouseStock = roundQuantity(
      Math.max(0, runningWarehouseStock - allocation.deductQuantity),
    );
    runningGlobalStock = roundQuantity(Math.max(0, runningGlobalStock - allocation.deductQuantity));
    const payload = buildExitMovementPayload({
      variantId: variant.id,
      batchId: batch.id,
      warehouseId: params.warehouseId,
      allocation,
      stockBefore,
      stockAfter: runningWarehouseStock,
      movementType: params.movementType,
      eventualityId: params.eventualityId,
      reasonOrNotes: params.reasonOrNotes,
      userId: params.userId,
    });
    movements.push(await saveInventoryMovement(em, payload));
  }

  variant.currentStock = runningGlobalStock;
  await em.getRepository(InventoryProductVariant).save(variant);
  return movements;
}

export async function incrementBatchForPositiveAdjustment(
  em: EntityManager,
  variantId: string,
  batchId: string,
  deltaQuantity: number,
  warehouseId?: string,
): Promise<InventoryBatch> {
  const batchRepo = em.getRepository(InventoryBatch);
  const existing = await batchRepo.findOne({
    where: { id: batchId, variantId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!existing) {
    throw new EntityNotFoundException('InventoryBatch', batchId);
  }
  if (warehouseId && existing.warehouseId !== warehouseId) {
    throw new InvalidDomainOperationException(
      `El lote "${existing.batchNumber}" no pertenece al almacén seleccionado para el ajuste.`,
    );
  }
  if (
    existing.status === InventoryBatchStatus.EXPIRED ||
    existing.status === InventoryBatchStatus.QUARANTINE
  ) {
    throw new InvalidDomainOperationException(
      `El lote "${existing.batchNumber}" está en estado ${existing.status} y no admite ajuste positivo directo.`,
    );
  }
  existing.availableQuantity = roundQuantity(Number(existing.availableQuantity) + deltaQuantity);
  if (existing.status === InventoryBatchStatus.DEPLETED) {
    existing.status = InventoryBatchStatus.ACTIVE;
  }
  return batchRepo.save(existing);
}

export async function resolveAndValidateStaffExitTargetInTx(
  em: EntityManager,
  staffDispensationService: StaffDispensationService | undefined,
  dto: RegisterStockExitDto,
  userId?: string,
): Promise<ResolvedStaffDispensationTarget | null> {
  if (!staffDispensationService || (!dto.contractPersonId && !dto.eventualityId)) {
    return null;
  }
  const target = await staffDispensationService.resolveTargetIfInternalStaff(em, {
    contractPersonId: dto.contractPersonId,
    eventualityId: dto.eventualityId,
  });
  const needsMetadata = requiresStaffDispensationMetadata({
    isInternalStaffContract: true,
    movementType: dto.movementType,
  });
  if (!target || !needsMetadata) {
    return null;
  }
  validateStaffDispensationMetadata(dto.staffDispensation);
  if (!userId) {
    throw new InvalidDomainOperationException(
      'Usuario autenticado requerido para registrar dispensación a personal interno.',
    );
  }
  return target;
}
