import { describe, expect, it } from 'vitest';
import {
  isBillingExemptContract,
  resolveInternalContractFinancialDefaults,
} from './staff-contract.helper';

describe('staff-contract.helper', () => {
  describe('isBillingExemptContract', () => {
    it('retorna true únicamente cuando isInternalStaff es true', () => {
      expect(isBillingExemptContract({ isInternalStaff: true })).toBe(true);
    });

    it('retorna false cuando isInternalStaff es false, null, undefined o el contrato es nulo', () => {
      expect(isBillingExemptContract({ isInternalStaff: false })).toBe(false);
      expect(isBillingExemptContract({ isInternalStaff: null })).toBe(false);
      expect(isBillingExemptContract({})).toBe(false);
      expect(isBillingExemptContract(null)).toBe(false);
      expect(isBillingExemptContract(undefined)).toBe(false);
    });
  });

  describe('resolveInternalContractFinancialDefaults', () => {
    it('retorna comisión, retención y monto mensual en 0 para contratos internos SIRCA', () => {
      expect(resolveInternalContractFinancialDefaults()).toEqual({
        advisorCommission: 0,
        retentionPercentage: 0,
        monthlyAmount: 0,
      });
    });
  });
});
