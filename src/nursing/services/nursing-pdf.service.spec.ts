import { describe, expect, it, vi } from 'vitest';
import type { PdfService } from '../../pdf/services/pdf.service';
import {
  TreatmentApplicationOrder,
  TreatmentApplicationOrderStatus,
} from '../entities/treatment-application-order.entity';
import type { NursingOrdersQueryService } from './nursing-orders-query.service';
import { NursingPdfService } from './nursing-pdf.service';

describe('NursingPdfService', () => {
  it('generates nursing order PDF without exposing dosage field', async () => {
    const mockOrder = {
      id: 'ord-1',
      orderNumber: 'ORD-TRT-2026-0009',
      status: TreatmentApplicationOrderStatus.PENDING,
      createdAt: new Date('2026-10-15T14:30:00Z'),
      appliedAt: null,
      clinicalIndications: 'Aplicar lento',
      nursingNotes: null,
      cancellationReason: null,
      vitalSigns: null,
      person: {
        name: 'Carlos Pérez',
        typeIdentityCard: 'V',
        identityCard: '12345678',
      },
      eventuality: {
        claimNumber: '20261015009',
        contractPerson: {
          contract: { code: 'SIR-100' },
          plan: { name: 'Plan Integral' },
        },
      },
      orderedByDoctor: {
        firstName: 'Ana',
        lastName: 'Gómez',
        specialty: 'Medicina General',
        mpps: '99887',
        digitalSignatureUrl: null,
      },
      orderedByUser: { email: 'doc@sirca.com' },
      appliedByUser: null,
      items: [
        {
          id: 'item-1',
          medicationName: 'Diclofenac 75mg',
          dosage: null,
          administrationRoute: 'Intramuscular',
          quantityOrdered: 1,
          quantityApplied: 0,
          isApplied: false,
          instructions: 'Glúteo derecho',
        },
      ],
      materials: [],
    } as unknown as TreatmentApplicationOrder;

    const queryService = {
      findOne: vi.fn().mockResolvedValue(mockOrder),
    } as unknown as NursingOrdersQueryService;
    const pdfService = {
      generatePdf: vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
    } as unknown as PdfService;

    const service = new NursingPdfService(queryService, pdfService);
    const result = await service.generateOrderPdf('ord-1');

    expect(result.filename).toBe('orden-tratamiento-ORD-TRT-2026-0009.pdf');
    expect(pdfService.generatePdf).toHaveBeenCalledWith(
      'treatment-application-order',
      expect.objectContaining({
        orderNumber: 'ORD-TRT-2026-0009',
        items: [
          {
            index: 1,
            medicationName: 'Diclofenac 75mg',
            administrationRoute: 'Intramuscular',
            quantityOrdered: '1',
            quantityApplied: '0',
            statusLabel: 'Pendiente',
            isApplied: false,
            instructions: 'Glúteo derecho',
          },
        ],
      }),
      expect.any(Object),
    );
  });
});
