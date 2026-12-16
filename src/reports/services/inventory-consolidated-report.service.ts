import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { Repository } from 'typeorm';
import { CARACAS_ZONE, formatDateES, getCaracasNow } from '../../common/utils/date.util';
import {
  InventoryBatch,
  InventoryBatchStatus,
} from '../../inventory/entities/inventory-batch.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryWarehouse } from '../../inventory/entities/inventory-warehouse.entity';
import { roundQuantity } from '../../inventory/helpers/inventory-domain.helper';
import { PdfService } from '../../pdf/services/pdf.service';
import { InventoryConsolidatedQueryDto } from '../dto/inventory-consolidated-query.dto';
import {
  buildConsolidatedStockAndAlerts,
  buildKardexReportRows,
  ConsolidatedBatchInput,
  ConsolidatedVariantInput,
  KardexMovementInput,
} from '../helpers/inventory-consolidated-report.helper';
import { buildInventoryPdfPayload } from '../helpers/inventory-consolidated-pdf.helper';
import { buildInventoryConsolidatedExcel } from '../helpers/inventory-report-excel.helper';
import { getGeneratedAtTimestamp, loadLogoBase64 } from '../report-utils';

@Injectable()
export class InventoryConsolidatedReportService {
  private readonly logger = new Logger(InventoryConsolidatedReportService.name);

  constructor(
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    @InjectRepository(InventoryBatch)
    private readonly batchRepo: Repository<InventoryBatch>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
    @InjectRepository(InventoryWarehouse)
    private readonly warehouseRepo: Repository<InventoryWarehouse>,
    private readonly pdfService: PdfService,
  ) {}

  private parseDateRange(
    startDate: string,
    endDate: string,
  ): { startDt: DateTime; endDt: DateTime; startOfDay: Date; endOfDay: Date } {
    if (!startDate || !endDate) {
      throw new BadRequestException('Debe indicar tanto startDate como endDate.');
    }
    const startDt = DateTime.fromISO(startDate, { zone: CARACAS_ZONE });
    const endDt = DateTime.fromISO(endDate, { zone: CARACAS_ZONE });
    if (!startDt.isValid || !endDt.isValid) {
      throw new BadRequestException(
        'Las fechas proporcionadas no tienen un formato válido (YYYY-MM-DD).',
      );
    }
    if (startDt.startOf('day') > endDt.endOf('day')) {
      throw new BadRequestException('La fecha inicial no puede ser posterior a la fecha final.');
    }
    return {
      startDt,
      endDt,
      startOfDay: startDt.startOf('day').toJSDate(),
      endOfDay: endDt.endOf('day').toJSDate(),
    };
  }

  private async fetchVariants(
    query: InventoryConsolidatedQueryDto,
  ): Promise<ConsolidatedVariantInput[]> {
    const qb = this.variantRepo
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.product', 'product')
      .leftJoinAndSelect('product.category', 'category')
      .where('v.deletedAt IS NULL')
      .andWhere('product.deletedAt IS NULL')
      .andWhere('v.isActive = true')
      .andWhere('product.isActive = true');

    if (query.productType)
      qb.andWhere('product.productType = :productType', { productType: query.productType });
    if (query.categoryId)
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });

    const variants = await qb.orderBy('product.name', 'ASC').addOrderBy('v.sku', 'ASC').getMany();
    return variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      productCode: v.product?.code ?? 'N/A',
      productName: v.product?.name ?? 'N/A',
      productType: v.product?.productType ?? InventoryProductType.MEDICAMENTO,
      categoryName: v.product?.category?.name ?? 'Sin Categoría',
      presentationLabel:
        [v.presentation, v.concentration, v.sizeOrGauge].filter(Boolean).join(' · ') || '-',
      unitOfMeasure: v.unitOfMeasure,
      storageLocation: v.storageLocation || '-',
      currentStock: Number(v.currentStock || 0),
      minStock: Number(v.minStock || 0),
      unitCost: Number(v.unitCost || 0),
    }));
  }

  private async fetchBatches(
    variantIds: readonly string[],
    warehouseId?: string,
  ): Promise<ConsolidatedBatchInput[]> {
    if (variantIds.length === 0) return [];
    const qb = this.batchRepo
      .createQueryBuilder('b')
      .leftJoinAndSelect('b.warehouse', 'warehouse')
      .where('b.variantId IN (:...variantIds)', { variantIds })
      .andWhere('(b.availableQuantity > 0 OR b.status IN (:...alertStatuses))', {
        alertStatuses: [InventoryBatchStatus.EXPIRED, InventoryBatchStatus.QUARANTINE],
      });
    if (warehouseId) {
      qb.andWhere('b.warehouseId = :warehouseId', { warehouseId });
    }
    const batches = await qb.orderBy('b.expirationDate', 'ASC').getMany();

    return batches.map((b) => ({
      id: b.id,
      variantId: b.variantId,
      warehouseId: b.warehouseId,
      warehouseName: b.warehouse?.name ?? null,
      batchNumber: b.batchNumber,
      commercialBrand: b.commercialBrand,
      expirationDate: b.expirationDate,
      availableQuantity: Number(b.availableQuantity || 0),
      unitCost: Number(b.unitCost || 0),
      status: b.status,
    }));
  }

  private async fetchMovements(
    query: InventoryConsolidatedQueryDto,
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<KardexMovementInput[]> {
    const qb = this.movementRepo
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.variant', 'v')
      .innerJoinAndSelect('v.product', 'product')
      .leftJoinAndSelect('m.batch', 'batch')
      .leftJoinAndSelect('m.warehouse', 'warehouse')
      .where('m.createdAt >= :startOfDay AND m.createdAt <= :endOfDay', { startOfDay, endOfDay })
      .andWhere('v.deletedAt IS NULL')
      .andWhere('product.deletedAt IS NULL');

    if (query.warehouseId)
      qb.andWhere('m.warehouseId = :warehouseId', { warehouseId: query.warehouseId });
    if (query.productType)
      qb.andWhere('product.productType = :productType', { productType: query.productType });
    if (query.categoryId)
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });

    const movs = await qb.orderBy('m.createdAt', 'DESC').getMany();
    return movs.map((m) => ({
      id: m.id,
      movementType: m.movementType,
      warehouseName: m.warehouse?.name ?? null,
      sku: m.variant?.sku ?? 'N/A',
      productName: m.variant?.product?.name ?? 'N/A',
      batchNumber: m.batch?.batchNumber ?? null,
      quantity: Number(m.quantity || 0),
      stockBefore: Number(m.stockBefore || 0),
      stockAfter: Number(m.stockAfter || 0),
      unitCost: Number(m.unitCost || 0),
      reasonOrNotes: m.reasonOrNotes,
      createdAt: m.createdAt,
    }));
  }

  async buildReportData(query: InventoryConsolidatedQueryDto) {
    const { startDt, endDt, startOfDay, endOfDay } = this.parseDateRange(
      query.startDate,
      query.endDate,
    );
    const warehouse = query.warehouseId
      ? await this.warehouseRepo.findOne({ where: { id: query.warehouseId } })
      : null;
    if (query.warehouseId && !warehouse) {
      throw new BadRequestException('El almacén seleccionado para el reporte no existe.');
    }

    const todayIso = getCaracasNow().toFormat('yyyy-MM-dd');
    const rawVariants = await this.fetchVariants(query);
    const batches = await this.fetchBatches(
      rawVariants.map((v) => v.id),
      query.warehouseId,
    );
    const variants = query.warehouseId
      ? rawVariants.map((v) => {
          const whStock = roundQuantity(
            batches
              .filter((b) => b.variantId === v.id && b.status === InventoryBatchStatus.ACTIVE)
              .reduce((sum, b) => sum + b.availableQuantity, 0),
          );
          return { ...v, currentStock: whStock };
        })
      : rawVariants;
    const movements = await this.fetchMovements(query, startOfDay, endOfDay);

    const stockAndAlerts = buildConsolidatedStockAndAlerts(variants, batches, todayIso, {
      alertFilter: query.alertFilter,
      expirationWindowDays: query.expirationWindowDays,
    });
    const kardex = buildKardexReportRows(movements);

    const filterParts = [
      `Kardex: ${formatDateES(startDt, 'dd/MM/yyyy')} al ${formatDateES(endDt, 'dd/MM/yyyy')}`,
    ];
    if (warehouse) filterParts.push(`Almacén: ${warehouse.name}`);
    if (query.productType) filterParts.push(`Tipo: ${query.productType}`);
    if (query.alertFilter && query.alertFilter !== 'ALL')
      filterParts.push(`Alertas: ${query.alertFilter}`);

    this.logger.log(
      `Inventory consolidated built: variants=${variants.length}, movements=${movements.length}, alerts=${stockAndAlerts.stockAlerts.length + stockAndAlerts.batchAlerts.length}`,
    );

    return {
      startDateFormatted: startDt.toFormat('dd/MM/yyyy'),
      endDateFormatted: endDt.toFormat('dd/MM/yyyy'),
      filtersSummary: filterParts.join(' · '),
      generatedAt: getGeneratedAtTimestamp(),
      stockRows: stockAndAlerts.stockRows,
      stockAlerts: stockAndAlerts.stockAlerts,
      batchAlerts: stockAndAlerts.batchAlerts,
      summary: stockAndAlerts.summary,
      totalValuationUsd: stockAndAlerts.summary.totalValuationUsd,
      kardexRows: kardex.rows,
      kardexSummary: kardex.summary,
    };
  }

  async generateExcel(query: InventoryConsolidatedQueryDto): Promise<Buffer> {
    const data = await this.buildReportData(query);
    return buildInventoryConsolidatedExcel(data);
  }

  async generatePdf(query: InventoryConsolidatedQueryDto): Promise<Buffer> {
    const data = await this.buildReportData(query);
    const logo = await loadLogoBase64(this.logger);
    return this.pdfService.generatePdf(
      'inventory-consolidated',
      buildInventoryPdfPayload(data, logo),
      { landscape: true },
    );
  }
}
