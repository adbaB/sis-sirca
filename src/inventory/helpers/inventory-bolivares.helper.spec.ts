import { computeTotalCostBs, resolveBolivaresCost } from './inventory-bolivares.helper';

describe('inventory-bolivares.helper', () => {
  it('computes unitCostBs from USD unitCost and BCV exchange rate', () => {
    const res = resolveBolivaresCost({
      unitCostUsd: 12.5,
      exchangeRate: 60.4,
    });
    expect(res).toEqual({
      unitCostUsd: 12.5,
      unitCostBs: 755,
      exchangeRate: 60.4,
    });
  });

  it('derives unitCostUsd when cost is entered directly in Bs per box with exchange rate', () => {
    const res = resolveBolivaresCost({
      unitCostUsd: 0,
      costPerBoxBs: 3000,
      unitsPerBox: 10,
      exchangeRate: 60,
    });
    expect(res).toEqual({
      unitCostUsd: 5,
      unitCostBs: 300,
      exchangeRate: 60,
    });
  });

  it('preserves explicit unitCostUsd and explicit unitCostBs without overwriting USD', () => {
    const res = resolveBolivaresCost({
      unitCostUsd: 10,
      unitCostBs: 650,
      exchangeRate: 60,
    });
    expect(res).toEqual({
      unitCostUsd: 10,
      unitCostBs: 650,
      exchangeRate: 60,
    });
  });

  it('falls back safely to 0 Bs when no exchange rate or Bs amount is available', () => {
    const res = resolveBolivaresCost({
      unitCostUsd: 8.75,
      exchangeRate: null,
    });
    expect(res).toEqual({
      unitCostUsd: 8.75,
      unitCostBs: 0,
      exchangeRate: null,
    });
  });

  it('computes total cost in Bs with 2-decimal rounding', () => {
    expect(computeTotalCostBs(3.5, 125.33)).toBe(438.66);
    expect(computeTotalCostBs(-2, 100)).toBe(0);
  });
});
