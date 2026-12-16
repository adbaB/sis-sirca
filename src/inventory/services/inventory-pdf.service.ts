import { Injectable, Logger } from '@nestjs/common';
import { getCaracasDateTime } from '../../common/utils/date.util';
import { PdfService } from '../../pdf/services/pdf.service';
import { loadLogoBase64 } from '../../reports/report-utils';
import { InventoryAdjustmentReasonCategory } from '../entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { roundMoney } from '../helpers/inventory-domain.helper';
import { InventoryAdjustmentsService } from './inventory-adjustments.service';
import { InventoryTransfersService } from './inventory-transfers.service';

const REASON_LABELS: Record<InventoryAdjustmentReasonCategory, string> = {
  [InventoryAdjustmentReasonCategory.PHYSICAL_COUNT]: 'Conteo Físico',
  [InventoryAdjustmentReasonCategory.DAMAGE_LOSS]: 'Daño o Merma',
  [InventoryAdjustmentReasonCategory.EXPIRATION_WRITE_OFF]: 'Baja por Vencimiento',
  [InventoryAdjustmentReasonCategory.DATA_CORRECTION]: 'Corrección de Datos',
  [InventoryAdjustmentReasonCategory.OTHER]: 'Otro Motivo',
};

@Injectable()
export class InventoryPdfService {
  private readonly logger = new Logger(InventoryPdfService.name);

  constructor(
    private readonly adjustmentsService: InventoryAdjustmentsService,
    private readonly transfersService: InventoryTransfersService,
    private readonly pdfService: PdfService,
  ) {}

  async generateAdjustmentPdf(id: string): Promise<{ pdfBuffer: Buffer; filename: string }> {
    const doc = await this.adjustmentsService.findOne(id);
    const logo = await loadLogoBase64(this.logger);

    const items = (doc.items ?? []).map((item, idx) => {
      const sign = item.direction === InventoryAdjustmentDirection.POSITIVE ? '+' : '-';
      const lineImpact = roundMoney(
        (item.direction === InventoryAdjustmentDirection.POSITIVE ? 1 : -1) *
          Number(item.deltaQuantity) *
          Number(item.unitCost),
      );
      const productName = item.variant?.product?.name ?? item.variant?.sku ?? 'Variante';
      const sku = item.variant?.sku ?? '—';

      return {
        index: idx + 1,
        sku,
        productName,
        batchNumber: item.batch?.batchNumber ?? 'Sin lote',
        theoreticalStock: Number(item.theoreticalStock)
          .toFixed(3)
          .replace(/\.?0+$/, ''),
        physicalStock: Number(item.physicalStock)
          .toFixed(3)
          .replace(/\.?0+$/, ''),
        deltaLabel: `${sign}${Number(item.deltaQuantity)
          .toFixed(3)
          .replace(/\.?0+$/, '')}`,
        isPositive: item.direction === InventoryAdjustmentDirection.POSITIVE,
        unitCostFormatted: `$${Number(item.unitCost).toFixed(2)}`,
        impactFormatted: `${lineImpact >= 0 ? '+' : '-'}$${Math.abs(lineImpact).toFixed(2)}`,
        notes: item.notes || '—',
      };
    });

    const netImpact = Number(doc.netCostImpact);
    const templateData = {
      logo,
      documentNumber: doc.documentNumber,
      warehouseLabel: doc.warehouse?.name ?? 'Almacén Principal',
      adjustmentDateFormatted: getCaracasDateTime(doc.adjustmentDate).toFormat(
        'dd/MM/yyyy hh:mm a',
      ),
      reasonCategoryLabel: REASON_LABELS[doc.reasonCategory] ?? doc.reasonCategory,
      reasonNotes: doc.reasonNotes,
      performedByLabel: doc.performedByUser?.email ?? doc.performedByUserId,
      totalPositiveUnits: Number(doc.totalPositiveUnits)
        .toFixed(3)
        .replace(/\.?0+$/, ''),
      totalNegativeUnits: Number(doc.totalNegativeUnits)
        .toFixed(3)
        .replace(/\.?0+$/, ''),
      netCostImpactFormatted: `${netImpact >= 0 ? '+' : '-'}$${Math.abs(netImpact).toFixed(2)}`,
      isNetPositive: netImpact >= 0,
      items,
    };

    const pdfBuffer = await this.pdfService.generatePdf('inventory-adjustment', templateData, {
      landscape: false,
      margin: { top: '20px', right: '20px', bottom: '45px', left: '20px' },
      displayHeaderFooter: true,
    });

    const safeNumber = doc.documentNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    return { pdfBuffer, filename: `ajuste-inventario-${safeNumber}.pdf` };
  }

  async generateTransferPdf(id: string): Promise<{ pdfBuffer: Buffer; filename: string }> {
    const transfer = await this.transfersService.findOne(id);
    const logo = await loadLogoBase64(this.logger);

    const items = (transfer.items ?? []).map((item, idx) => {
      const qty = Number(item.quantity);
      const unitCost = Number(item.unitCost);
      const subtotal = roundMoney(qty * unitCost);
      const exp = item.sourceBatch?.expirationDate
        ? String(item.sourceBatch.expirationDate).slice(0, 10)
        : '—';

      return {
        index: idx + 1,
        sku: item.variant?.sku ?? '—',
        productName: item.variant?.product?.name ?? item.variant?.sku ?? 'Variante',
        batchNumber: item.sourceBatch?.batchNumber ?? '—',
        expirationFormatted: exp,
        quantityFormatted: qty.toFixed(3).replace(/\.?0+$/, ''),
        unitCostFormatted: `$${unitCost.toFixed(2)}`,
        subtotalFormatted: `$${subtotal.toFixed(2)}`,
        notes: item.notes || '—',
      };
    });

    const templateData = {
      logo,
      transferNumber: transfer.transferNumber,
      transferDateFormatted: getCaracasDateTime(transfer.transferDate).toFormat(
        'dd/MM/yyyy hh:mm a',
      ),
      sourceWarehouseLabel: transfer.sourceWarehouse?.name ?? transfer.sourceWarehouseId,
      destinationWarehouseLabel:
        transfer.destinationWarehouse?.name ?? transfer.destinationWarehouseId,
      performedByLabel: transfer.performedByUser?.email ?? transfer.performedByUserId,
      notes: transfer.notes ?? null,
      totalUnitsFormatted: Number(transfer.totalUnits)
        .toFixed(3)
        .replace(/\.?0+$/, ''),
      totalCostFormatted: `$${Number(transfer.totalCost).toFixed(2)}`,
      items,
    };

    const pdfBuffer = await this.pdfService.generatePdf('inventory-transfer', templateData, {
      landscape: false,
      margin: { top: '20px', right: '20px', bottom: '45px', left: '20px' },
      displayHeaderFooter: true,
    });

    const safeNumber = transfer.transferNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    return { pdfBuffer, filename: `transferencia-almacen-${safeNumber}.pdf` };
  }
}
