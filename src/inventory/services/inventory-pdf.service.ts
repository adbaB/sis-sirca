import { Injectable, Logger } from '@nestjs/common';
import { getCaracasDateTime } from '../../common/utils/date.util';
import { PdfService } from '../../pdf/services/pdf.service';
import { loadLogoBase64 } from '../../reports/report-utils';
import { InventoryAdjustmentReasonCategory } from '../entities/inventory-adjustment-document.entity';
import { InventoryAdjustmentDirection } from '../entities/inventory-adjustment-item.entity';
import { roundMoney } from '../helpers/inventory-domain.helper';
import { InventoryAdjustmentsService } from './inventory-adjustments.service';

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
}
