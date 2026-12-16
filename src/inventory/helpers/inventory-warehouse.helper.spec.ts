import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions';
import {
  assertWarehouseAllowsCapability,
  assertWarehouseCanBeDeactivated,
  resolveEffectiveVariantScope,
  type WarehouseCapabilityShape,
} from './inventory-warehouse.helper';

const principalWh: WarehouseCapabilityShape = {
  id: 'wh-1',
  code: 'ALM-PRINCIPAL',
  name: 'Almacén Principal',
  isDefault: true,
  allowsDispatch: true,
  allowsTreatmentApplication: false,
  isActive: true,
};

const nursingWh: WarehouseCapabilityShape = {
  id: 'wh-2',
  code: 'ALM-ENFERMERIA',
  name: 'Almacén de Enfermería',
  isDefault: false,
  allowsDispatch: false,
  allowsTreatmentApplication: true,
  isActive: true,
};

describe('inventory-warehouse.helper', () => {
  describe('assertWarehouseAllowsCapability', () => {
    it('allows DISPATCH when warehouse is active and allowsDispatch is true', () => {
      expect(() => assertWarehouseAllowsCapability(principalWh, 'DISPATCH')).not.toThrow();
    });

    it('rejects DISPATCH when warehouse has allowsDispatch=false', () => {
      expect(() => assertWarehouseAllowsCapability(nursingWh, 'DISPATCH')).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('allows TREATMENT_APPLICATION when warehouse is active and allowsTreatmentApplication is true', () => {
      expect(() =>
        assertWarehouseAllowsCapability(nursingWh, 'TREATMENT_APPLICATION'),
      ).not.toThrow();
    });

    it('rejects TREATMENT_APPLICATION when warehouse has allowsTreatmentApplication=false', () => {
      expect(() => assertWarehouseAllowsCapability(principalWh, 'TREATMENT_APPLICATION')).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('rejects inactive warehouse even if capability flag is true', () => {
      expect(() =>
        assertWarehouseAllowsCapability({ ...principalWh, isActive: false }, 'DISPATCH'),
      ).toThrow(InvalidDomainOperationException);
    });
  });

  describe('assertWarehouseCanBeDeactivated', () => {
    it('blocks deactivation of default warehouse', () => {
      expect(() => assertWarehouseCanBeDeactivated(principalWh, 0)).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('blocks deactivation when active stock is greater than zero', () => {
      expect(() => assertWarehouseCanBeDeactivated(nursingWh, 5.5)).toThrow(
        InvalidDomainOperationException,
      );
    });

    it('allows deactivation of non-default warehouse with zero active stock', () => {
      expect(() => assertWarehouseCanBeDeactivated(nursingWh, 0)).not.toThrow();
    });
  });

  describe('resolveEffectiveVariantScope', () => {
    it('forces TREATMENT_APPLICATION capability when user lacks read:inventory', () => {
      const scope = resolveEffectiveVariantScope({
        requestedWarehouseId: 'wh-1',
        requestedCapability: 'DISPATCH',
        userHasReadInventory: false,
      });
      expect(scope.effectiveCapability).toBe('TREATMENT_APPLICATION');
      expect(scope.enforceTreatmentOnly).toBe(true);
      expect(scope.requestedWarehouseId).toBe('wh-1');
    });

    it('respects requested capability and warehouse when user has read:inventory', () => {
      const scope = resolveEffectiveVariantScope({
        requestedWarehouseId: 'wh-1',
        requestedCapability: 'DISPATCH',
        userHasReadInventory: true,
      });
      expect(scope.effectiveCapability).toBe('DISPATCH');
      expect(scope.enforceTreatmentOnly).toBe(false);
      expect(scope.requestedWarehouseId).toBe('wh-1');
    });
  });
});
