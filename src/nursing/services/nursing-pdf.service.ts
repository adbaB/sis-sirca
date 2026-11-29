import { Injectable, Logger } from '@nestjs/common';
import { getCaracasDateTime } from '../../common/utils/date.util';
import { PdfService } from '../../pdf/services/pdf.service';
import { loadLogoBase64 } from '../../reports/report-utils';
import { TreatmentApplicationOrderStatus } from '../entities/treatment-application-order.entity';
import { NursingOrdersQueryService } from './nursing-orders-query.service';

const STATUS_LABELS: Record<TreatmentApplicationOrderStatus, string> = {
  [TreatmentApplicationOrderStatus.PENDING]: 'Pendiente',
  [TreatmentApplicationOrderStatus.IN_PROGRESS]: 'En Atención',
  [TreatmentApplicationOrderStatus.APPLIED]: 'Aplicado',
  [TreatmentApplicationOrderStatus.CANCELLED]: 'Cancelado',
};

function formatQty(value: number): string {
  return Number(value)
    .toFixed(3)
    .replace(/\.?0+$/, '');
}

@Injectable()
export class NursingPdfService {
  private readonly logger = new Logger(NursingPdfService.name);

  constructor(
    private readonly queryService: NursingOrdersQueryService,
    private readonly pdfService: PdfService,
  ) {}

  /**
   * Genera el PDF oficial de la Orden de Aplicación de Tratamiento (`ORD-TRT-YYYY-NNNN`).
   */
  async generateOrderPdf(id: string): Promise<{ pdfBuffer: Buffer; filename: string }> {
    const order = await this.queryService.findOne(id);
    const logo = await loadLogoBase64(this.logger);

    const doc = order.orderedByDoctor;
    const person = order.person;
    const evt = order.eventuality;

    const items = (order.items ?? []).map((item, idx) => ({
      index: idx + 1,
      medicationName: item.medicationName,
      dosage: item.dosage,
      administrationRoute: item.administrationRoute || '—',
      quantityOrdered: formatQty(item.quantityOrdered),
      quantityApplied: item.isApplied ? formatQty(item.quantityApplied) : '0',
      statusLabel:
        order.status === TreatmentApplicationOrderStatus.APPLIED
          ? item.isApplied
            ? 'Aplicado'
            : 'Omitido'
          : 'Pendiente',
      isApplied: item.isApplied,
      instructions: item.instructions || '—',
    }));

    const materials = (order.materials ?? []).map((mat, idx) => ({
      index: idx + 1,
      materialName: mat.materialName,
      quantityUsed: formatQty(mat.quantityUsed),
      notes: mat.notes || '—',
    }));

    const templateData = {
      logo,
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabel: STATUS_LABELS[order.status] ?? order.status,
      isAppliedOrder: order.status === TreatmentApplicationOrderStatus.APPLIED,
      isCancelledOrder: order.status === TreatmentApplicationOrderStatus.CANCELLED,
      createdAtFormatted: getCaracasDateTime(order.createdAt).toFormat('dd/MM/yyyy hh:mm a'),
      appliedAtFormatted: order.appliedAt
        ? getCaracasDateTime(order.appliedAt).toFormat('dd/MM/yyyy hh:mm a')
        : null,
      claimNumber: evt?.claimNumber || 'N/A',
      patientName: person?.name || 'Afiliado SIRCA',
      patientIdCard: person
        ? `${person.typeIdentityCard || 'V'}-${person.identityCard || ''}`
        : 'N/A',
      contractCode: evt?.contractPerson?.contract?.code || 'N/A',
      planName: evt?.contractPerson?.plan?.name || 'Plan SIRCA',
      doctorFullName: doc ? `Dr(a). ${doc.firstName} ${doc.lastName}` : 'Orden de Servicio',
      doctorSpecialty: doc?.specialty || 'Atención Médica',
      doctorMpps: doc?.mpps || 'N/A',
      doctorSignatureUrl: doc?.digitalSignatureUrl || null,
      orderedByLabel: order.orderedByUser?.email || 'Sistema',
      appliedByLabel: order.appliedByUser?.email || 'Personal de Enfermería',
      clinicalIndications: order.clinicalIndications || null,
      nursingNotes: order.nursingNotes || null,
      cancellationReason: order.cancellationReason || null,
      vitalSigns: order.vitalSigns || null,
      items,
      materials,
      hasMaterials: materials.length > 0,
    };

    const pdfBuffer = await this.pdfService.generatePdf(
      'treatment-application-order',
      templateData,
      {
        landscape: false,
        margin: { top: '18px', right: '18px', bottom: '40px', left: '18px' },
        displayHeaderFooter: true,
      },
    );

    const safeNumber = order.orderNumber.replace(/[^a-zA-Z0-9_-]/g, '');
    return { pdfBuffer, filename: `orden-tratamiento-${safeNumber}.pdf` };
  }
}
