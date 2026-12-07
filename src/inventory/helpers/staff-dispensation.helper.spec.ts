import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import {
  isInternalStaffContract,
  requiresStaffDispensationMetadata,
  resolveAuthorizerDisplayName,
  validateStaffDispensationMetadata,
} from './staff-dispensation.helper';

describe('staff-dispensation.helper', () => {
  const validAuthorizerId = '11111111-2222-4333-8444-555555555555';

  describe('isInternalStaffContract', () => {
    it('retorna true solo cuando contract.isInternalStaff es true', () => {
      expect(isInternalStaffContract({ isInternalStaff: true })).toBe(true);
      expect(isInternalStaffContract({ isInternalStaff: false })).toBe(false);
      expect(isInternalStaffContract(null)).toBe(false);
      expect(isInternalStaffContract(undefined)).toBe(false);
    });
  });

  describe('requiresStaffDispensationMetadata', () => {
    it('retorna false si el contrato no es de personal interno', () => {
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: false,
          movementType: InventoryMovementType.EXIT_DISPENSATION,
        }),
      ).toBe(false);
    });

    it('retorna true para salidas de dispensación, eventualidad o enfermería en contrato interno', () => {
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: true,
          movementType: InventoryMovementType.EXIT_DISPENSATION,
        }),
      ).toBe(true);
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: true,
          movementType: InventoryMovementType.EXIT_EVENTUALITY,
        }),
      ).toBe(true);
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: true,
          movementType: InventoryMovementType.EXIT_NURSING_APPLICATION,
        }),
      ).toBe(true);
      expect(requiresStaffDispensationMetadata({ isInternalStaffContract: true })).toBe(true);
    });

    it('retorna false para ajustes o descarte por vencimiento aunque exista referencia', () => {
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: true,
          movementType: InventoryMovementType.EXIT_ADJUSTMENT,
        }),
      ).toBe(false);
      expect(
        requiresStaffDispensationMetadata({
          isInternalStaffContract: true,
          movementType: InventoryMovementType.EXIT_EXPIRED,
        }),
      ).toBe(false);
    });
  });

  describe('validateStaffDispensationMetadata', () => {
    it('retorna metadatos normalizados (trim) cuando todos los campos son válidos', () => {
      const result = validateStaffDispensationMetadata({
        clinicalReason: '  Cefalea tensional aguda en guardia  ',
        staffDepartment: '  Atención Primaria  ',
        staffRole: '  Analista Operativo  ',
        authorizerUserId: `  ${validAuthorizerId} `,
      });

      expect(result).toEqual({
        clinicalReason: 'Cefalea tensional aguda en guardia',
        staffDepartment: 'Atención Primaria',
        staffRole: 'Analista Operativo',
        authorizerUserId: validAuthorizerId,
      });
    });

    it('lanza InvalidDomainOperationException cuando faltan los metadatos', () => {
      expect(() => validateStaffDispensationMetadata(undefined)).toThrow(
        InvalidDomainOperationException,
      );
      expect(() => validateStaffDispensationMetadata(null)).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('lanza InvalidDomainOperationException si clinicalReason tiene menos de 5 caracteres', () => {
      expect(() =>
        validateStaffDispensationMetadata({
          clinicalReason: 'dol ',
          staffDepartment: 'APS',
          staffRole: 'Analista',
          authorizerUserId: validAuthorizerId,
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('lanza InvalidDomainOperationException si staffDepartment o staffRole tienen menos de 2 caracteres', () => {
      expect(() =>
        validateStaffDispensationMetadata({
          clinicalReason: 'Fiebre persistente',
          staffDepartment: 'A',
          staffRole: 'Analista',
          authorizerUserId: validAuthorizerId,
        }),
      ).toThrow(InvalidDomainOperationException);

      expect(() =>
        validateStaffDispensationMetadata({
          clinicalReason: 'Fiebre persistente',
          staffDepartment: 'Operaciones',
          staffRole: ' ',
          authorizerUserId: validAuthorizerId,
        }),
      ).toThrow(InvalidDomainOperationException);
    });

    it('lanza InvalidDomainOperationException si authorizerUserId no es un UUID válido', () => {
      expect(() =>
        validateStaffDispensationMetadata({
          clinicalReason: 'Control de tensión arterial',
          staffDepartment: 'Administración',
          staffRole: 'Coordinador',
          authorizerUserId: 'not-a-uuid',
        }),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('resolveAuthorizerDisplayName', () => {
    it('prioriza nombre completo de doctor, luego advisor.name y finalmente email', () => {
      expect(
        resolveAuthorizerDisplayName({
          email: 'doc@sirca.com',
          doctor: { firstName: 'Ana', lastName: 'Pérez' },
          advisor: { name: 'Ana Asesor' },
        }),
      ).toBe('Ana Pérez');

      expect(
        resolveAuthorizerDisplayName({
          email: 'adv@sirca.com',
          doctor: null,
          advisor: { name: 'Carlos López' },
        }),
      ).toBe('Carlos López');

      expect(
        resolveAuthorizerDisplayName({
          email: 'admin@sirca.com',
          doctor: null,
          advisor: null,
        }),
      ).toBe('admin@sirca.com');
    });
  });
});
