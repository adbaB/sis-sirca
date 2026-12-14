import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { TreatmentApplicationOrderStatus } from '../../nursing/entities/treatment-application-order.entity';
import {
  ExtractionSourceType,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityStatus } from '../enums/eventuality.enum';
import {
  assertEventualityCancellable,
  hasActiveDispensedInventory,
  isCancellableEventualityStatus,
} from './eventuality-cancellation.helper';

describe('eventuality-cancellation.helper', () => {
  describe('isCancellableEventualityStatus', () => {
    it.each([
      EventualityStatus.PENDING_APPROVAL,
      EventualityStatus.DOCTOR_QUEUE,
      EventualityStatus.SCHEDULED,
      EventualityStatus.CLINIC_PROCESS,
    ])('permite estado previo a facturación: %s', (status) => {
      expect(isCancellableEventualityStatus(status)).toBe(true);
    });

    it.each([
      EventualityStatus.WAITING_INVOICE,
      EventualityStatus.UNDER_ADMIN_REVIEW,
      EventualityStatus.CLOSED,
      EventualityStatus.CANCELLED,
      EventualityStatus.REJECTED,
    ])('rechaza estado en facturación o terminal: %s', (status) => {
      expect(isCancellableEventualityStatus(status)).toBe(false);
    });
  });

  describe('hasActiveDispensedInventory', () => {
    it('retorna true cuando hay consumo SIRCA activo con cantidad pendiente de devolución', () => {
      expect(
        hasActiveDispensedInventory([
          {
            status: ExtractionStatus.ADDED,
            sourceType: ExtractionSourceType.SIRCA_INVENTORY,
            inventoryMovementId: 'mov-1',
            quantity: 2,
            returnedQuantity: 1,
          },
        ]),
      ).toBe(true);
    });

    it('retorna false cuando el insumo fue devuelto por completo, removido o es manual/OCR', () => {
      expect(
        hasActiveDispensedInventory([
          {
            status: ExtractionStatus.ADDED,
            sourceType: ExtractionSourceType.SIRCA_INVENTORY,
            inventoryMovementId: 'mov-1',
            quantity: 2,
            returnedQuantity: 2,
          },
          {
            status: ExtractionStatus.REMOVED,
            sourceType: ExtractionSourceType.SIRCA_INVENTORY,
            inventoryMovementId: 'mov-2',
            quantity: 1,
            returnedQuantity: 0,
          },
          {
            status: ExtractionStatus.EXTRACTED,
            sourceType: ExtractionSourceType.OCR,
            inventoryMovementId: null,
            quantity: 3,
            returnedQuantity: 0,
          },
        ]),
      ).toBe(false);
    });
  });

  describe('assertEventualityCancellable', () => {
    it('aprueba eventualidad en CLINIC_PROCESS sin consumos SIRCA y solo órdenes PENDING o CANCELLED', () => {
      expect(() =>
        assertEventualityCancellable({
          status: EventualityStatus.CLINIC_PROCESS,
          nursingOrderStatuses: [
            TreatmentApplicationOrderStatus.PENDING,
            TreatmentApplicationOrderStatus.CANCELLED,
          ],
          hasDispensedInventory: false,
        }),
      ).not.toThrow();
    });

    it('lanza InvalidDomainOperationException si el estado está en WAITING_INVOICE o CLOSED', () => {
      expect(() =>
        assertEventualityCancellable({
          status: EventualityStatus.WAITING_INVOICE,
          nursingOrderStatuses: [],
          hasDispensedInventory: false,
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('lanza InvalidDomainOperationException si existe orden de enfermería IN_PROGRESS o APPLIED', () => {
      expect(() =>
        assertEventualityCancellable({
          status: EventualityStatus.CLINIC_PROCESS,
          nursingOrderStatuses: [TreatmentApplicationOrderStatus.APPLIED],
          hasDispensedInventory: false,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        assertEventualityCancellable({
          status: EventualityStatus.CLINIC_PROCESS,
          nursingOrderStatuses: [TreatmentApplicationOrderStatus.IN_PROGRESS],
          hasDispensedInventory: false,
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('lanza InvalidDomainOperationException si existen insumos SIRCA dispensados activos', () => {
      expect(() =>
        assertEventualityCancellable({
          status: EventualityStatus.CLINIC_PROCESS,
          nursingOrderStatuses: [],
          hasDispensedInventory: true,
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });
});
