import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryPeriodSnapshot } from '../entities/inventory-period-snapshot.entity';
import { roundMoney, roundQuantity } from '../helpers/inventory-domain.helper';
import {
  applyMovementsToOpeningState,
  getCaracasMonthBounds,
  getCurrentCaracasPeriodMonth,
  getLatestClosedCaracasPeriodMonth,
  getPreviousPeriodMonth,
  listPeriodMonthsBetween,
  normalizeBatchNumber,
  parseCaracasMonth,
  type PeriodBalanceState,
} from '../helpers/inventory-period-snapshot.helper';

@Injectable()
export class InventoryPeriodSnapshotService {
  private readonly logger = new Logger(InventoryPeriodSnapshotService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryPeriodSnapshot)
    private readonly snapshotRepo: Repository<InventoryPeriodSnapshot>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
  ) {}

  async getSnapshotRowsForMonth(
    periodMonth: string,
    warehouseId?: string,
  ): Promise<InventoryPeriodSnapshot[]> {
    return this.snapshotRepo.find({
      where: {
        periodMonth,
        ...(warehouseId ? { warehouseId } : {}),
      },
    });
  }

  /**
   * Garantiza de forma perezosa e idempotente que existan snapshots para todos los meses
   * cerrados hasta `targetPeriodMonth` (nunca cierra el mes abierto actual ni meses futuros).
   */
  @Transactional()
  async ensureSnapshotsUpToMonth(targetPeriodMonth: string): Promise<string[]> {
    const latestClosed = getLatestClosedCaracasPeriodMonth();
    const effectiveTarget = targetPeriodMonth <= latestClosed ? targetPeriodMonth : latestClosed;

    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const snapRepo = em.getRepository(InventoryPeriodSnapshot);
    const movRepo = em.getRepository(InventoryMovement);

    const latestSnapRow = await snapRepo
      .createQueryBuilder('s')
      .select('MAX(s.periodMonth)', 'maxMonth')
      .getRawOne<{ maxMonth: string | null }>();

    let firstMissingMonth: string;
    if (latestSnapRow?.maxMonth) {
      firstMissingMonth = parseCaracasMonth(latestSnapRow.maxMonth)
        .plus({ months: 1 })
        .toFormat('yyyy-MM');
    } else {
      const earliestMov = await movRepo
        .createQueryBuilder('m')
        .select('MIN(m.createdAt)', 'minDate')
        .getRawOne<{ minDate: Date | string | null }>();
      if (!earliestMov?.minDate) {
        return [];
      }
      firstMissingMonth = DateTime.fromJSDate(new Date(earliestMov.minDate))
        .setZone(CARACAS_ZONE)
        .toFormat('yyyy-MM');
    }

    if (firstMissingMonth > effectiveTarget) {
      return [];
    }

    const monthsToClose = listPeriodMonthsBetween(firstMissingMonth, effectiveTarget);
    const generated: string[] = [];
    for (const month of monthsToClose) {
      await this.generateMonthSnapshotInTx(em, month);
      generated.push(month);
    }
    return generated;
  }

  @Transactional()
  async generateMonthSnapshot(periodMonth: string): Promise<number> {
    const currentOpenMonth = getCurrentCaracasPeriodMonth();
    if (periodMonth >= currentOpenMonth) {
      return 0;
    }
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    return this.generateMonthSnapshotInTx(em, periodMonth);
  }

  private async generateMonthSnapshotInTx(em: EntityManager, periodMonth: string): Promise<number> {
    const { startAt, endExclusiveAt } = getCaracasMonthBounds(periodMonth);
    const prevMonth = getPreviousPeriodMonth(periodMonth);
    const snapRepo = em.getRepository(InventoryPeriodSnapshot);
    const movRepo = em.getRepository(InventoryMovement);

    const prevSnapshots = await snapRepo.find({ where: { periodMonth: prevMonth } });
    const openingRows: PeriodBalanceState[] = prevSnapshots.map((s) => {
      const layerCostBs = roundMoney(Number(s.layerUnitCostBs || s.closingUnitCostBs || 0));
      return {
        warehouseId: s.warehouseId,
        variantId: s.variantId,
        batchId: s.batchId ?? null,
        batchNumber: normalizeBatchNumber(s.batchNumber),
        layerUnitCostBs: layerCostBs,
        stock: roundQuantity(Number(s.closingStock)),
        valueUsd: roundMoney(Number(s.closingValueUsd)),
        valueBs: roundMoney(Number(s.closingValueBs)),
        lastUnitCostBs: roundMoney(Number(s.closingUnitCostBs || layerCostBs)),
      };
    });

    const movements = await movRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.batch', 'batch')
      .where('m.createdAt >= :startAt AND m.createdAt < :endExclusiveAt', {
        startAt,
        endExclusiveAt,
      })
      .orderBy('m.createdAt', 'ASC')
      .addOrderBy('m.id', 'ASC')
      .getMany();

    // Para snapshots por (almacén, variante, lote, costo unitario Bs.), TRANSFER_IN/OUT afectan su respectivo almacén
    const closingMap = applyMovementsToOpeningState(
      openingRows,
      movements.map((m) => ({
        warehouseId: m.warehouseId,
        variantId: m.variantId,
        batchId: m.batchId ?? null,
        batchNumber: normalizeBatchNumber(m.batch?.batchNumber),
        movementType: m.movementType,
        quantity: Number(m.quantity),
        unitCost: Number(m.unitCost),
        unitCostBs: Number(m.unitCostBs ?? 0),
        totalCostBs: Number(m.totalCostBs ?? 0),
      })),
      'WAREHOUSE_LEDGER',
    );

    const rowsToPersist: Array<Partial<InventoryPeriodSnapshot>> = [];
    for (const entry of closingMap.values()) {
      if (entry.stock <= 0) continue;
      const layerUnitCostBs = roundMoney(
        Number(entry.layerUnitCostBs || entry.lastUnitCostBs || 0),
      );
      const closingUnitCostBs =
        layerUnitCostBs > 0
          ? layerUnitCostBs
          : roundMoney(entry.valueBs / entry.stock) || entry.lastUnitCostBs;
      rowsToPersist.push({
        periodMonth,
        cutoffAt: endExclusiveAt,
        warehouseId: entry.warehouseId,
        variantId: entry.variantId,
        batchId: entry.batchId ?? null,
        batchNumber: normalizeBatchNumber(entry.batchNumber),
        layerUnitCostBs,
        closingStock: entry.stock,
        closingValueUsd: entry.valueUsd,
        closingValueBs: entry.valueBs,
        closingUnitCostBs,
      });
    }

    await snapRepo.delete({ periodMonth });
    if (rowsToPersist.length > 0) {
      await snapRepo.upsert(rowsToPersist, [
        'periodMonth',
        'warehouseId',
        'variantId',
        'batchNumber',
        'layerUnitCostBs',
      ]);
    }
    this.logger.log(
      `Snapshot mensual generado periodMonth=${periodMonth} rows=${rowsToPersist.length}`,
    );
    return rowsToPersist.length;
  }
}
