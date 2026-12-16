import { Injectable, Logger, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { EntityNotFoundException } from '../../common/exceptions/domain-exceptions';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { roundMoney } from '../../inventory/helpers/inventory-domain.helper';
import { resolveCapableWarehouseInTx } from '../../inventory/helpers/inventory-warehouse-tx.helper';
import { validateStaffDispensationMetadata } from '../../inventory/helpers/staff-dispensation.helper';
import { InventoryStockService } from '../../inventory/services/inventory-stock.service';
import { StaffDispensationService } from '../../inventory/services/staff-dispensation.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { ExecuteTreatmentOrderDto } from '../dto/execute-treatment-order.dto';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import { TreatmentApplicationOrderItem } from '../entities/treatment-application-order-item.entity';
import {
  processAppliedMedicationsInTx,
  processMaterialsInTx,
} from '../helpers/nursing-execution-items.helper';
import { applyNursingCoverageChargeInTx } from '../helpers/nursing-execution-tx.helper';
import {
  assertEventualityAllowsOrderExecution,
  assertOrderTransitionAllowed,
  validateAndNormalizeOrderExecution,
} from '../helpers/nursing-treatment.helper';

@Injectable()
export class NursingTreatmentExecutionService {
  private readonly logger = new Logger(NursingTreatmentExecutionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryStockService: InventoryStockService,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly systemSettingsService: SystemSettingsService,
    @Optional()
    private readonly staffDispensationService?: StaffDispensationService,
  ) {}

  /**
   * Ejecuta atómicamente la aplicación de tratamiento en enfermería:
   * descuenta medicamentos + materiales por FEFO, registra consumos SIRCA_INVENTORY
   * y carga la cobertura en ContractCoveragePeriod con tope dinámico.
   */
  @Transactional()
  async executeOrder(
    id: string,
    dto: ExecuteTreatmentOrderDto,
    userId: string,
  ): Promise<TreatmentApplicationOrder> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const orderRepo = em.getRepository(TreatmentApplicationOrder);
    const order = await orderRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!order) throw new EntityNotFoundException('TreatmentApplicationOrder', id);
    assertOrderTransitionAllowed(order.status, TreatmentApplicationOrderStatus.APPLIED);

    const orderItems = await em.getRepository(TreatmentApplicationOrderItem).find({
      where: { orderId: order.id },
      order: { createdAt: 'ASC' },
    });
    const eventuality = await em.getRepository(Eventuality).findOne({
      where: { id: order.eventualityId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventuality', order.eventualityId);
    assertEventualityAllowsOrderExecution(eventuality.status);

    const normalized = validateAndNormalizeOrderExecution({
      orderItems,
      appliedItems: dto.appliedItems,
      materials: dto.materials,
      vitalSigns: dto.vitalSigns,
      nursingNotes: dto.nursingNotes,
    });
    const staffTarget = this.staffDispensationService
      ? await this.staffDispensationService.resolveTargetIfInternalStaff(em, {
          eventualityId: eventuality.id,
        })
      : null;
    if (staffTarget) {
      validateStaffDispensationMetadata(dto.staffDispensation);
    }
    const appliedFactor = await this.resolveAppliedFactor(eventuality);
    const warehouse = await resolveCapableWarehouseInTx(
      em,
      'TREATMENT_APPLICATION',
      dto.warehouseId,
    );

    const medTotals = await processAppliedMedicationsInTx(em, this.inventoryStockService, {
      order,
      orderItems,
      normalizedApplied: normalized.appliedItems,
      appliedFactor,
      warehouseId: warehouse.id,
      userId,
    });
    const matTotals = await processMaterialsInTx(em, this.inventoryStockService, {
      order,
      materials: normalized.materials,
      appliedFactor,
      warehouseId: warehouse.id,
      userId,
    });
    if (staffTarget && this.staffDispensationService) {
      await this.staffDispensationService.recordDispensation(em, {
        contractId: staffTarget.contractId,
        contractPersonId: staffTarget.contractPersonId,
        eventualityId: eventuality.id,
        inventoryMovementId: medTotals.firstMovementId ?? matTotals.firstMovementId ?? null,
        metadata: dto.staffDispensation,
        createdByUserId: userId,
      });
    }

    const totalInventoryCost = roundMoney(medTotals.totalCost + matTotals.totalCost);
    const totalCoverageRequested = roundMoney(
      medTotals.totalCoverageRequested + matTotals.totalCoverageRequested,
    );
    const coverageAdded = await applyNursingCoverageChargeInTx(em, this.coveragePeriodService, {
      eventuality,
      orderNumber: order.orderNumber,
      medTotals,
      matTotals,
      totalInventoryCost,
      totalCoverageRequested,
    });

    const now = new Date();
    order.status = TreatmentApplicationOrderStatus.APPLIED;
    order.warehouseId = warehouse.id;
    order.appliedByUserId = userId;
    order.appliedAt = now;
    order.startedAt = order.startedAt ?? now;
    order.vitalSigns = dto.vitalSigns ?? order.vitalSigns ?? null;
    order.nursingNotes = dto.nursingNotes ?? order.nursingNotes ?? null;
    order.totalInventoryCost = totalInventoryCost;
    order.totalCoverageCharged = coverageAdded;
    await orderRepo.save(order);

    this.logger.log(
      `Orden aplicada orderId=${order.id} eventualityId=${eventuality.id} cost=${totalInventoryCost} coverage=${coverageAdded}`,
    );
    return (await this.loadHydratedOrder(em, order.id)) ?? order;
  }

  private async resolveAppliedFactor(eventuality: Eventuality): Promise<number> {
    const current = Number(eventuality.appliedFactor || 0);
    if (current > 0) return current;
    return this.systemSettingsService.getNumeric('DEFAULT_SERVICE_PRICE_FACTOR', 2.0);
  }

  private loadHydratedOrder(
    em: EntityManager,
    id: string,
  ): Promise<TreatmentApplicationOrder | null> {
    return em.getRepository(TreatmentApplicationOrder).findOne({
      where: { id },
      relations: {
        eventuality: { contractPerson: { contract: true, plan: true } },
        person: true,
        orderedByDoctor: true,
        warehouse: true,
        items: { variant: { product: true } },
        materials: { variant: { product: true } },
      },
      order: { items: { createdAt: 'ASC' }, materials: { createdAt: 'ASC' } },
    });
  }
}
