import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { EventualityStatus } from '../../eventualities/entities/eventuality.entity';
import { TreatmentApplicationOrderStatus } from '../entities/treatment-application-order.entity';
import {
  assertEventualityAllowsOrderCreation,
  assertEventualityAllowsOrderExecution,
  assertOrderTransitionAllowed,
  buildNursingItemDisplayName,
  calculateNursingCoverageCharge,
  canSyncOrderFromConsultation,
  validateAndNormalizeOrderExecution,
} from './nursing-treatment.helper';

describe('nursing-treatment.helper', () => {
  describe('assertOrderTransitionAllowed', () => {
    it('permite transiciones PENDING -> IN_PROGRESS | CANCELLED e IN_PROGRESS -> APPLIED | CANCELLED', () => {
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.PENDING,
          TreatmentApplicationOrderStatus.IN_PROGRESS,
        ),
      ).not.toThrow();
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.PENDING,
          TreatmentApplicationOrderStatus.CANCELLED,
        ),
      ).not.toThrow();
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.IN_PROGRESS,
          TreatmentApplicationOrderStatus.APPLIED,
        ),
      ).not.toThrow();
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.IN_PROGRESS,
          TreatmentApplicationOrderStatus.CANCELLED,
        ),
      ).not.toThrow();
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.PENDING,
          TreatmentApplicationOrderStatus.APPLIED,
        ),
      ).not.toThrow();
    });

    it('rechaza transiciones desde APPLIED o CANCELLED o retrocesos inválidos', () => {
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.APPLIED,
          TreatmentApplicationOrderStatus.CANCELLED,
        ),
      ).toThrow(InvalidDomainOperationException);
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.CANCELLED,
          TreatmentApplicationOrderStatus.IN_PROGRESS,
        ),
      ).toThrow(InvalidDomainOperationException);
      expect(() =>
        assertOrderTransitionAllowed(
          TreatmentApplicationOrderStatus.IN_PROGRESS,
          TreatmentApplicationOrderStatus.PENDING,
        ),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('canSyncOrderFromConsultation', () => {
    it('solo permite sincronización automática cuando la orden está en estado PENDING', () => {
      expect(canSyncOrderFromConsultation(TreatmentApplicationOrderStatus.PENDING)).toBe(true);
      expect(canSyncOrderFromConsultation(TreatmentApplicationOrderStatus.IN_PROGRESS)).toBe(false);
      expect(canSyncOrderFromConsultation(TreatmentApplicationOrderStatus.APPLIED)).toBe(false);
      expect(canSyncOrderFromConsultation(TreatmentApplicationOrderStatus.CANCELLED)).toBe(false);
    });
  });

  describe('assertEventualityAllowsOrderCreation / Execution', () => {
    it('rechaza creación manual en eventualidades CLOSED, CANCELLED o REJECTED', () => {
      expect(() =>
        assertEventualityAllowsOrderCreation(EventualityStatus.DOCTOR_QUEUE),
      ).not.toThrow();
      expect(() =>
        assertEventualityAllowsOrderCreation(EventualityStatus.WAITING_INVOICE),
      ).not.toThrow();
      expect(() => assertEventualityAllowsOrderCreation(EventualityStatus.CLOSED)).toThrow(
        InvalidDomainOperationException,
      );
      expect(() => assertEventualityAllowsOrderCreation(EventualityStatus.CANCELLED)).toThrow(
        InvalidDomainOperationException,
      );
      expect(() => assertEventualityAllowsOrderCreation(EventualityStatus.REJECTED)).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('permite ejecución en eventualidades abiertas o CLOSED, pero rechaza CANCELLED o REJECTED', () => {
      expect(() =>
        assertEventualityAllowsOrderExecution(EventualityStatus.CLINIC_PROCESS),
      ).not.toThrow();
      expect(() => assertEventualityAllowsOrderExecution(EventualityStatus.CLOSED)).not.toThrow();
      expect(() => assertEventualityAllowsOrderExecution(EventualityStatus.CANCELLED)).toThrow(
        InvalidDomainOperationException,
      );
      expect(() => assertEventualityAllowsOrderExecution(EventualityStatus.REJECTED)).toThrow(
        InvalidDomainOperationException,
      );
    });
  });

  describe('validateAndNormalizeOrderExecution', () => {
    const orderItems = [{ id: 'oi-1' }, { id: 'oi-2' }];

    it('normaliza quantityApplied=0 para ítems omitidos y valida quantityApplied > 0 si isApplied=true', () => {
      const normalized = validateAndNormalizeOrderExecution({
        orderItems,
        appliedItems: [
          { orderItemId: 'oi-1', isApplied: true, quantityApplied: 2 },
          { orderItemId: 'oi-2', isApplied: false, quantityApplied: 1 },
        ],
        materials: [{ variantId: 'var-mat-2', quantityUsed: 1, notes: 'Jeringa' }],
      });

      expect(normalized.appliedItems).toEqual([
        { orderItemId: 'oi-1', isApplied: true, quantityApplied: 2 },
        { orderItemId: 'oi-2', isApplied: false, quantityApplied: 0 },
      ]);
      expect(normalized.materials).toHaveLength(1);
    });

    it('rechaza isApplied=true con quantityApplied <= 0', () => {
      expect(() =>
        validateAndNormalizeOrderExecution({
          orderItems,
          appliedItems: [{ orderItemId: 'oi-1', isApplied: true, quantityApplied: 0 }],
          materials: [],
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('rechaza orden sin ítems aplicados, sin materiales y sin signos vitales/notas', () => {
      expect(() =>
        validateAndNormalizeOrderExecution({
          orderItems,
          appliedItems: [{ orderItemId: 'oi-1', isApplied: false, quantityApplied: 0 }],
          materials: [],
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('permite ejecución solo de control cuando hay signos vitales o notas de enfermería', () => {
      const normalized = validateAndNormalizeOrderExecution({
        orderItems,
        appliedItems: [{ orderItemId: 'oi-1', isApplied: false, quantityApplied: 0 }],
        materials: [],
        vitalSigns: { ta: '120/80' },
      });
      expect(normalized.appliedItems[0].quantityApplied).toBe(0);
    });

    it('rechaza orderItemId desconocido o duplicado', () => {
      expect(() =>
        validateAndNormalizeOrderExecution({
          orderItems,
          appliedItems: [{ orderItemId: 'oi-unknown', isApplied: true, quantityApplied: 1 }],
          materials: [],
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        validateAndNormalizeOrderExecution({
          orderItems,
          appliedItems: [
            { orderItemId: 'oi-1', isApplied: true, quantityApplied: 1 },
            { orderItemId: 'oi-1', isApplied: false, quantityApplied: 0 },
          ],
          materials: [],
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('calculateNursingCoverageCharge', () => {
    it('usa salePrice cuando está definido y respeta isCoveredByPolicy=true', () => {
      const result = calculateNursingCoverageCharge({
        unitCost: 4.5,
        variantSalePrice: 12.0,
        appliedFactor: 2.0,
        isCoveredByPolicy: true,
        quantity: 3,
      });

      expect(result).toEqual({
        unitCost: 4.5,
        totalCost: 13.5,
        effectiveUnitPrice: 12.0,
        calculatedSalePrice: 36.0,
        coveredCharge: 36.0,
      });
    });

    it('aplica unitCost * appliedFactor cuando salePrice es null y devuelve coveredCharge=0 si no está cubierto', () => {
      const covered = calculateNursingCoverageCharge({
        unitCost: 5.25,
        variantSalePrice: null,
        appliedFactor: 1.8,
        isCoveredByPolicy: true,
        quantity: 2,
      });
      expect(covered).toEqual({
        unitCost: 5.25,
        totalCost: 10.5,
        effectiveUnitPrice: 9.45,
        calculatedSalePrice: 18.9,
        coveredCharge: 18.9,
      });

      const uncovered = calculateNursingCoverageCharge({
        unitCost: 5.25,
        variantSalePrice: null,
        appliedFactor: 1.8,
        isCoveredByPolicy: false,
        quantity: 2,
      });
      expect(uncovered.calculatedSalePrice).toBe(18.9);
      expect(uncovered.coveredCharge).toBe(0);
    });
  });

  describe('buildNursingItemDisplayName', () => {
    it('concatena nombre del producto, concentración/calibre y presentación o recurre al SKU', () => {
      expect(
        buildNursingItemDisplayName('Jeringa 5cc', {
          sku: 'JER-5CC',
          sizeOrGauge: '21G x 1.5"',
          presentation: 'Estéril',
        }),
      ).toBe('Jeringa 5cc 21G x 1.5" Estéril');

      expect(buildNursingItemDisplayName(undefined, { sku: 'SOL-09' })).toBe('SOL-09');
    });
  });
});
