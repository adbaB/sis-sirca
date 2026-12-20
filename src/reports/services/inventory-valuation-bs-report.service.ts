import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { formatDateES } from '../../common/utils/date.util';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryWarehouse } from '../../inventory/entities/inventory-warehouse.entity';
import {
  getDateCaracasBounds,
  getPreviousPeriodMonth,
  normalizeBatchNumber,
  type PeriodBalanceState,
} from '../../inventory/helpers/inventory-period-snapshot.helper';
import { InventoryPeriodSnapshotService } from '../../inventory/services/inventory-period-snapshot.service';
import { PdfService } from '../../pdf/services/pdf.service';
import { InventoryValuationBsQueryDto } from '../dto/inventory-valuation-bs-query.dto';
import { buildInventoryValuationBsExcel } from '../helpers/inventory-valuation-bs-excel.helper';
import {
  formatArt177PeriodLabels,
  resolveFiscalCompanyHeader,
} from '../helpers/inventory-valuation-bs-fiscal.helper';
import {
  buildInventoryValuationBsReport,
  type ValuationBsMovementInput,
  type ValuationBsVariantInput,
} from '../helpers/inventory-valuation-bs-report.helper';
import type { InventoryValuationBsReportData } from '../interfaces/inventory-valuation-bs-report.interface';
import { getGeneratedAtTimestamp, loadLogoBase64 } from '../report-utils';

const BS_NUMBER_FMT = new Intl.NumberFormat('es-VE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatBsPdf(value: number): string {
  return BS_NUMBER_FMT.format(Number(value || 0));
}

@Injectable()
export class InventoryValuationBsReportService {
  private readonly logger = new Logger(InventoryValuationBsReportService.name);

  constructor(
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
    @InjectRepository(InventoryWarehouse)
    private readonly warehouseRepo: Repository<InventoryWarehouse>,
    private readonly snapshotService: InventoryPeriodSnapshotService,
    private readonly pdfService: PdfService,
  ) {}

  async buildReportData(
    query: InventoryValuationBsQueryDto,
  ): Promise<InventoryValuationBsReportData> {
    if (!query.startDate || !query.endDate || query.startDate > query.endDate) {
      throw new BadRequestException(
        'Rango de fechas inválido: startDate debe ser menor o igual a endDate.',
      );
    }

    const bounds = getDateCaracasBounds(query.startDate, query.endDate);
    const warehouse = query.warehouseId
      ? await this.warehouseRepo.findOne({ where: { id: query.warehouseId } })
      : null;
    if (query.warehouseId && !warehouse) {
      throw new BadRequestException('El almacén seleccionado para el reporte no existe.');
    }

    const prevMonth = getPreviousPeriodMonth(bounds.periodMonthOfStart);
    await this.snapshotService.ensureSnapshotsUpToMonth(prevMonth);
    const snapshotRows = await this.snapshotService.getSnapshotRowsForMonth(
      prevMonth,
      query.warehouseId,
    );

    const openingSnapshots: PeriodBalanceState[] = snapshotRows.map((s) => {
      const layerCostBs = Number(s.layerUnitCostBs || s.closingUnitCostBs || 0);
      return {
        warehouseId: s.warehouseId,
        variantId: s.variantId,
        batchId: s.batchId ?? null,
        batchNumber: normalizeBatchNumber(s.batchNumber),
        layerUnitCostBs: layerCostBs,
        stock: Number(s.closingStock || 0),
        valueUsd: Number(s.closingValueUsd || 0),
        valueBs: Number(s.closingValueBs || 0),
        lastUnitCostBs: Number(s.closingUnitCostBs || layerCostBs),
      };
    });

    const [variants, deltaMovements, periodMovements] = await Promise.all([
      this.fetchVariants(query),
      bounds.monthStartAt < bounds.startAt
        ? this.fetchMovements(query, bounds.monthStartAt, bounds.startAt)
        : Promise.resolve([]),
      this.fetchMovements(query, bounds.startAt, bounds.endExclusiveAt),
    ]);

    const computed = buildInventoryValuationBsReport({
      variants,
      openingSnapshots,
      deltaMovements,
      periodMovements,
      scopedWarehouseId: query.warehouseId,
    });

    const warehouseLabel = warehouse ? warehouse.name : 'Todos (Global)';
    const filterParts = [
      `Período: ${formatDateES(bounds.startAt, 'dd/MM/yyyy')} al ${query.endDate.split('-').reverse().join('/')}`,
      `Almacén: ${warehouseLabel}`,
    ];
    if (query.productType) filterParts.push(`Tipo: ${query.productType}`);

    const fiscalHeader = resolveFiscalCompanyHeader();
    const periodLabels = formatArt177PeriodLabels(query.startDate, query.endDate);

    return {
      startDateFormatted: query.startDate.split('-').reverse().join('/'),
      endDateFormatted: query.endDate.split('-').reverse().join('/'),
      filtersSummary: filterParts.join(' · '),
      generatedAt: getGeneratedAtTimestamp(),
      fiscalHeader,
      headerPeriodLabel: periodLabels.headerPeriodLabel,
      sheetName: periodLabels.sheetName,
      warehouseLabel,
      warehouseCode: warehouse?.code ?? null,
      rows: computed.rows,
      movementDetails: computed.movementDetails,
      summary: computed.summary,
    };
  }

  async generateExcel(query: InventoryValuationBsQueryDto): Promise<Buffer> {
    const data = await this.buildReportData(query);
    return buildInventoryValuationBsExcel(data);
  }

  async generatePdf(query: InventoryValuationBsQueryDto): Promise<Buffer> {
    const data = await this.buildReportData(query);
    const logo = await loadLogoBase64(this.logger);
    const s = data.summary;
    const payload = {
      logo,
      fiscalHeader: data.fiscalHeader,
      headerPeriodLabel: data.headerPeriodLabel,
      warehouseLabel: data.warehouseLabel,
      startDateFormatted: data.startDateFormatted,
      endDateFormatted: data.endDateFormatted,
      filtersSummary: data.filtersSummary,
      generatedAt: data.generatedAt,
      hasRows: data.rows.length > 0,
      rows: data.rows.map((r) => ({
        code: r.code,
        description: r.description,
        isNewEntryInPeriod: r.isNewEntryInPeriod,
        openingStock: r.openingStock,
        openingUnitCostBsFmt: formatBsPdf(r.openingUnitCostBs),
        openingValueBsFmt: formatBsPdf(r.openingValueBs),
        entriesQty: r.entriesQty,
        entriesUnitCostBsFmt: formatBsPdf(r.entriesUnitCostBs),
        entriesValueBsFmt: formatBsPdf(r.entriesValueBs),
        exitsQty: r.exitsQty,
        exitsUnitCostBsFmt: formatBsPdf(r.exitsUnitCostBs),
        exitsValueBsFmt: formatBsPdf(r.exitsValueBs),
        selfConsumptionQty: r.selfConsumptionQty,
        selfConsumptionValueBsFmt: formatBsPdf(r.selfConsumptionValueBs),
        closingStock: r.closingStock,
        closingValueBsFmt: formatBsPdf(r.closingValueBs),
      })),
      kpis: {
        totalLayers: s.totalLayers,
        totalVariants: s.totalVariants,
        totalOpeningStock: s.totalOpeningStock,
        totalOpeningBsFmt: formatBsPdf(s.totalOpeningValueBs),
        totalEntriesQty: s.totalEntriesQty,
        totalEntriesBsFmt: formatBsPdf(s.totalEntriesValueBs),
        totalExitsQty: s.totalExitsQty,
        totalExitsBsFmt: formatBsPdf(s.totalExitsValueBs),
        totalSelfConsumptionQty: s.totalSelfConsumptionQty,
        totalSelfConsumptionBsFmt: formatBsPdf(s.totalSelfConsumptionValueBs),
        totalClosingStock: s.totalClosingStock,
        totalClosingBsFmt: formatBsPdf(s.totalClosingValueBs),
      },
    };
    return this.pdfService.generatePdf('inventory-valuation-bs', payload, { landscape: true });
  }

  private async fetchVariants(
    query: InventoryValuationBsQueryDto,
  ): Promise<ValuationBsVariantInput[]> {
    const qb = this.variantRepo
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.product', 'product')
      .leftJoinAndSelect('product.category', 'category')
      .where('v.deletedAt IS NULL')
      .andWhere('product.deletedAt IS NULL');
    if (query.productType) {
      qb.andWhere('product.productType = :productType', { productType: query.productType });
    }
    if (query.categoryId) {
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    const list = await qb.orderBy('product.name', 'ASC').addOrderBy('v.sku', 'ASC').getMany();
    return list.map((v) => ({
      id: v.id,
      sku: v.sku,
      alternativeCode: v.alternativeCode ?? null,
      productName: v.product?.name ?? 'N/A',
      productType: v.product?.productType ?? InventoryProductType.MEDICAMENTO,
      categoryName: v.product?.category?.name ?? 'Sin Categoría',
      presentationLabel:
        [v.presentation, v.concentration, v.sizeOrGauge].filter(Boolean).join(' · ') || '-',
      unitOfMeasure: v.unitOfMeasure,
      unitCostUsd: Number(v.unitCost || 0),
      unitCostBs: Number(v.unitCostBs || 0),
    }));
  }

  private async fetchMovements(
    query: InventoryValuationBsQueryDto,
    startAt: Date,
    endExclusiveAt: Date,
  ): Promise<ValuationBsMovementInput[]> {
    const qb = this.movementRepo
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.variant', 'v')
      .innerJoinAndSelect('v.product', 'product')
      .leftJoinAndSelect('m.batch', 'batch')
      .leftJoinAndSelect('m.warehouse', 'warehouse')
      .where('m.createdAt >= :startAt AND m.createdAt < :endExclusiveAt', {
        startAt,
        endExclusiveAt,
      })
      .andWhere('v.deletedAt IS NULL')
      .andWhere('product.deletedAt IS NULL');

    if (query.warehouseId) {
      qb.andWhere('m.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    }
    if (query.productType) {
      qb.andWhere('product.productType = :productType', { productType: query.productType });
    }
    if (query.categoryId) {
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });
    }

    const list = await qb.orderBy('m.createdAt', 'ASC').addOrderBy('m.id', 'ASC').getMany();
    return list.map((m) => ({
      id: m.id,
      warehouseId: m.warehouseId,
      warehouseName: m.warehouse?.name ?? 'Almacén Principal',
      variantId: m.variantId,
      batchNumber: normalizeBatchNumber(m.batch?.batchNumber),
      movementType: m.movementType,
      quantity: Number(m.quantity || 0),
      unitCost: Number(m.unitCost || 0),
      unitCostBs: Number(m.unitCostBs || 0),
      totalCostBs: Number(m.totalCostBs || 0),
      exchangeRate:
        m.exchangeRate !== null && m.exchangeRate !== undefined ? Number(m.exchangeRate) : null,
      reasonOrNotes: m.reasonOrNotes ?? '',
      createdAt: m.createdAt,
    }));
  }
}
