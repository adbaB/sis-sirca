import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { EventualityStatus } from '../entities/eventuality.entity';
import { ExtractionStatus } from '../entities/eventuality-extraction-detail.entity';
import {
  assertEventualityAllowsInventoryDispatch,
  computeProportionalReturnAmounts,
  resolveInventoryChargePricing,
} from './eventuality-inventory.helper';

describe('eventuality-inventory.helper', () => {
  describe('assertEventualityAllowsInventoryDispatch', () => {
    it.each([
      EventualityStatus.CLINIC_PROCESS,
      EventualityStatus.DOCTOR_QUEUE,
      EventualityStatus.SCHEDULED,
      EventualityStatus.WAITING_INVOICE,
      EventualityStatus.UNDER_ADMIN_REVIEW,
    ])('permite despacho y devolución en estado %s', (status) => {
      expect(() => assertEventualityAllowsInventoryDispatch(status)).not.toThrow();
    });

    it.each([
      EventualityStatus.PENDING_APPROVAL,
      EventualityStatus.CLOSED,
      EventualityStatus.CANCELLED,
      EventualityStatus.REJECTED,
    ])('rechaza despacho y devolución en estado bloqueado %s', (status) => {
      expect(() => assertEventualityAllowsInventoryDispatch(status)).toThrow(
        InvalidDomainOperationException,
      );
    });
  });

  describe('resolveInventoryChargePricing', () => {
    it('usa variantSalePrice cuando está definido y respeta cobertura activa', () => {
      const result = resolveInventoryChargePricing({
        unitCost: 4.5,
        variantSalePrice: 12.25,
        appliedFactor: 2.0,
        isCoveredByPolicy: true,
        quantity: 3,
      });

      expect(result).toEqual({
        unitCost: 4.5,
        totalCost: 13.5,
        effectiveUnitPrice: 12.25,
        calculatedSalePrice: 36.75,
        coveredCharge: 36.75,
      });
    });

    it('calcula precio usando unitCost * appliedFactor cuando variantSalePrice es null', () => {
      const result = resolveInventoryChargePricing({
        unitCost: 3.33,
        variantSalePrice: null,
        appliedFactor: 1.8,
        isCoveredByPolicy: true,
        quantity: 2,
      });

      // 3.33 * 1.8 = 5.994 -> 5.99; 5.99 * 2 = 11.98
      expect(result).toEqual({
        unitCost: 3.33,
        totalCost: 6.66,
        effectiveUnitPrice: 5.99,
        calculatedSalePrice: 11.98,
        coveredCharge: 11.98,
      });
    });

    it('establece coveredCharge en 0 cuando el producto no está cubierto por póliza', () => {
      const result = resolveInventoryChargePricing({
        unitCost: 10,
        variantSalePrice: 25,
        appliedFactor: 2.0,
        isCoveredByPolicy: false,
        quantity: 2,
      });

      expect(result).toEqual({
        unitCost: 10,
        totalCost: 20,
        effectiveUnitPrice: 25,
        calculatedSalePrice: 50,
        coveredCharge: 0,
      });
    });
  });

  describe('computeProportionalReturnAmounts', () => {
    it('calcula devolución parcial actualizando totales netos y cobertura proporcional', () => {
      const result = computeProportionalReturnAmounts({
        detailQuantity: 10,
        alreadyReturned: 0,
        returnQuantity: 4,
        totalCost: 50,
        calculatedSalePrice: 100,
        isCoveredByPolicy: true,
      });

      expect(result).toEqual({
        nextReturnedQuantity: 4,
        remainingActiveQuantity: 6,
        isFullReturn: false,
        nextStatus: ExtractionStatus.ADDED,
        returnedCost: 20,
        returnedSalePrice: 40,
        returnedCoverage: 40,
        nextTotalCost: 30,
        nextCalculatedSalePrice: 60,
      });
    });

    it('marca REMOVED y libera el total restante cuando se devuelve el remanente completo', () => {
      const result = computeProportionalReturnAmounts({
        detailQuantity: 10,
        alreadyReturned: 4,
        returnQuantity: 6,
        totalCost: 30,
        calculatedSalePrice: 60,
        isCoveredByPolicy: true,
      });

      expect(result).toEqual({
        nextReturnedQuantity: 10,
        remainingActiveQuantity: 0,
        isFullReturn: true,
        nextStatus: ExtractionStatus.REMOVED,
        returnedCost: 30,
        returnedSalePrice: 60,
        returnedCoverage: 60,
        nextTotalCost: 30,
        nextCalculatedSalePrice: 60,
      });
    });

    it('devuelve cobertura 0 si el producto no estaba cubierto por póliza', () => {
      const result = computeProportionalReturnAmounts({
        detailQuantity: 5,
        alreadyReturned: 0,
        returnQuantity: 2,
        totalCost: 25,
        calculatedSalePrice: 50,
        isCoveredByPolicy: false,
      });

      expect(result.returnedCoverage).toBe(0);
      expect(result.returnedCost).toBe(10);
      expect(result.nextTotalCost).toBe(15);
    });

    it('rechaza si la cantidad a devolver excede el saldo activo del renglón', () => {
      expect(() =>
        computeProportionalReturnAmounts({
          detailQuantity: 5,
          alreadyReturned: 3,
          returnQuantity: 2.5,
          totalCost: 10,
          calculatedSalePrice: 20,
          isCoveredByPolicy: true,
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });
});
