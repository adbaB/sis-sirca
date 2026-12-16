import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { InventoryMovementType } from '../../inventory/entities/inventory-movement.entity';
import { roundMoney } from '../../inventory/helpers/inventory-domain.helper';
import { resolveCapableWarehouseInTx } from '../../inventory/helpers/inventory-warehouse-tx.helper';
import { InventoryStockService } from '../../inventory/services/inventory-stock.service';
import { StaffDispensationService } from '../../inventory/services/staff-dispensation.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import {
  DispatchEventualityInventoryDto,
  DispatchEventualityInventoryItemDto,
  ReturnEventualityInventoryDto,
} from '../dto/dispatch-eventuality-inventory.dto';
import { Eventuality } from '../entities/eventuality.entity';
import {
  EventualityExtractionDetail,
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import {
  applyReturnInventoryUpdatesInTx,
  createDispatchedExtractionDetailsInTx,
  resolveAndValidateStaffDispatchTargetInTx,
} from '../helpers/eventuality-inventory-tx.helper';
import { assertEventualityAllowsInventoryDispatch } from '../helpers/eventuality-inventory.helper';

export interface DispatchEventualityInventoryResult {
  readonly eventuality: Eventuality;
  readonly dispatchedDetails: EventualityExtractionDetail[];
  readonly coverageAdded: number;
  readonly patientExcessAdded: number;
}

export interface ReturnEventualityInventoryResult {
  readonly eventuality: Eventuality;
  readonly updatedDetail: EventualityExtractionDetail;
  readonly returnMovementId: string;
}

@Injectable()
export class EventualityInventoryService {
  private readonly logger = new Logger(EventualityInventoryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryStockService: InventoryStockService,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly systemSettingsService: SystemSettingsService,
    @Optional()
    private readonly staffDispensationService?: StaffDispensationService,
  ) {}

  /**
   * Despacha medicamentos o materiales desde el inventario SIRCA por FEFO dentro de
   * una transacción atómica, creando renglones `SIRCA_INVENTORY` y reservando cobertura con tope.
   */
  @Transactional()
  async dispatchFromInventory(
    eventualityId: string,
    dto: DispatchEventualityInventoryDto,
    userId?: string,
  ): Promise<DispatchEventualityInventoryResult> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const eventuality = await this.lockEditableEventuality(em, eventualityId);
    const warehouse = await resolveCapableWarehouseInTx(em, 'DISPATCH', dto.warehouseId);
    const staffTarget = await resolveAndValidateStaffDispatchTargetInTx(
      em,
      this.staffDispensationService,
      eventuality.id,
      dto.staffDispensation,
      userId,
    );
    const factor = await this.resolveAppliedFactor(eventuality);

    const sortedItems = [...dto.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    const dispatchedDetails: EventualityExtractionDetail[] = [];
    let totalAddedCost = 0;
    let totalCoveredAdded = 0;

    for (const item of sortedItems) {
      const itemResult = await this.dispatchSingleItem(
        em,
        eventuality,
        item,
        factor,
        warehouse.id,
        userId,
      );
      dispatchedDetails.push(...itemResult.details);
      totalAddedCost = roundMoney(totalAddedCost + itemResult.addedCost);
      totalCoveredAdded = roundMoney(totalCoveredAdded + itemResult.coveredAdded);
    }

    if (staffTarget && this.staffDispensationService && userId) {
      await this.staffDispensationService.recordDispensation(em, {
        contractId: staffTarget.contractId,
        contractPersonId: staffTarget.contractPersonId,
        eventualityId: eventuality.id,
        inventoryMovementId: dispatchedDetails[0]?.inventoryMovementId ?? null,
        metadata: dto.staffDispensation,
        createdByUserId: userId,
      });
    }

    const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
    const capRes = await this.coveragePeriodService.updateLockedCoverageWithCap(
      eventuality.coveragePeriodId,
      oldLocked,
      roundMoney(oldLocked + totalCoveredAdded),
      em,
    );
    const coverageAdded = roundMoney(Math.max(0, capRes.actualLockedAmount - oldLocked));
    const patientExcessAdded = roundMoney(Math.max(0, totalCoveredAdded - coverageAdded));

    eventuality.totalCost = roundMoney(Number(eventuality.totalCost || 0) + totalAddedCost);
    eventuality.reservedCoverageAmount = capRes.actualLockedAmount;
    eventuality.totalCoverageDeducted = capRes.actualLockedAmount;
    const savedEventuality = await em.getRepository(Eventuality).save(eventuality);

    this.logger.log(
      `Despacho inventario SIRCA eventualityId=${eventuality.id} details=${dispatchedDetails.length}`,
    );
    return { eventuality: savedEventuality, dispatchedDetails, coverageAdded, patientExcessAdded };
  }

  /**
   * Ejecuta la devolución parcial o total de un renglón `SIRCA_INVENTORY` hacia el lote original,
   * registra `ENTRY_RETURN` en Kardex y libera proporcionalmente la cobertura reservada.
   */
  @Transactional()
  async returnToInventory(
    eventualityId: string,
    detailId: string,
    dto: ReturnEventualityInventoryDto,
    userId?: string,
  ): Promise<ReturnEventualityInventoryResult> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const eventuality = await this.lockEditableEventuality(em, eventualityId);
    const detail = await this.lockReturnableDetail(em, eventualityId, detailId);

    const { updatedDetail, returnMovement, plan } = await applyReturnInventoryUpdatesInTx(
      em,
      detail,
      dto.quantity,
      dto.reason,
      userId,
    );

    const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
    const capRes = await this.coveragePeriodService.updateLockedCoverageWithCap(
      eventuality.coveragePeriodId,
      oldLocked,
      roundMoney(Math.max(0, oldLocked - plan.returnedCoverage)),
      em,
    );
    eventuality.totalCost = roundMoney(
      Math.max(0, Number(eventuality.totalCost || 0) - plan.returnedCost),
    );
    eventuality.reservedCoverageAmount = capRes.actualLockedAmount;
    eventuality.totalCoverageDeducted = capRes.actualLockedAmount;
    const savedEventuality = await em.getRepository(Eventuality).save(eventuality);

    this.logger.log(
      `Devolución inventario SIRCA eventualityId=${eventuality.id} detailId=${detail.id} movementId=${returnMovement.id}`,
    );
    return { eventuality: savedEventuality, updatedDetail, returnMovementId: returnMovement.id };
  }

  private async lockEditableEventuality(
    em: EntityManager,
    eventualityId: string,
  ): Promise<Eventuality> {
    const eventuality = await em.getRepository(Eventuality).findOne({
      where: { id: eventualityId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', eventualityId);
    assertEventualityAllowsInventoryDispatch(eventuality.status);
    return eventuality;
  }

  private async lockReturnableDetail(
    em: EntityManager,
    eventualityId: string,
    detailId: string,
  ): Promise<EventualityExtractionDetail> {
    const detail = await em.getRepository(EventualityExtractionDetail).findOne({
      where: { id: detailId, eventualityId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!detail) throw new EntityNotFoundException('EventualityExtractionDetail', detailId);
    if (detail.sourceType !== ExtractionSourceType.SIRCA_INVENTORY) {
      throw new InvalidDomainOperationException(
        'Solo los consumos originados desde el Inventario SIRCA admiten devolución auditable.',
      );
    }
    if (
      detail.status === ExtractionStatus.REMOVED ||
      !detail.inventoryVariantId ||
      !detail.inventoryMovementId
    ) {
      throw new InvalidDomainOperationException(
        'El renglón seleccionado ya fue devuelto o carece de trazabilidad de movimiento en inventario.',
      );
    }
    return detail;
  }

  private async resolveAppliedFactor(eventuality: Eventuality): Promise<number> {
    const currentFactor = Number(eventuality.appliedFactor || 0);
    if (currentFactor > 0) return currentFactor;
    return this.systemSettingsService.getNumeric('DEFAULT_SERVICE_PRICE_FACTOR', 2.0);
  }

  private async dispatchSingleItem(
    em: EntityManager,
    eventuality: Eventuality,
    item: DispatchEventualityInventoryItemDto,
    factor: number,
    warehouseId: string,
    userId?: string,
  ) {
    const note =
      item.notes ?? `Despacho a eventualidad ${eventuality.claimNumber || eventuality.id}`;
    const deduction = await this.inventoryStockService.deductStockFefoWithinTransaction(em, {
      variantId: item.variantId,
      warehouseId,
      batchId: item.batchId,
      quantity: item.quantity,
      movementType: InventoryMovementType.EXIT_EVENTUALITY,
      eventualityId: eventuality.id,
      reasonOrNotes: note,
      userId,
      excludeExpired: true,
    });

    return createDispatchedExtractionDetailsInTx(em, eventuality.id, deduction, factor);
  }
}
