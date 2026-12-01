export interface InternalContractFinancialDefaults {
  readonly advisorCommission: number;
  readonly retentionPercentage: number;
  readonly monthlyAmount: number;
}

/**
 * Indica si el contrato corresponde a personal interno SIRCA y está exento
 * de facturación, cobranza, mora, proyecciones y comisiones.
 */
export function isBillingExemptContract(
  contract?: { isInternalStaff?: boolean | null } | null,
): boolean {
  return contract?.isInternalStaff === true;
}

/**
 * Retorna los valores financieros forzados en cero para contratos de personal interno SIRCA.
 */
export function resolveInternalContractFinancialDefaults(): InternalContractFinancialDefaults {
  return {
    advisorCommission: 0,
    retentionPercentage: 0,
    monthlyAmount: 0,
  };
}
