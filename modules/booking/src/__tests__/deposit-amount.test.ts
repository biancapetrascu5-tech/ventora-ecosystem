import { describe, it, expect } from 'vitest';
import { depositAmount, feeAmount, lateCancelSplit } from '../server/deposit-amount.js';

// Lot B.22b: how much deposit a service asks (decisions of the founder, 02.12.2026).
describe('depositAmount', () => {
  it('a fixed amount, in the business currency, never above the price', () => {
    const fixed = { kind: 'fixed', amountMinor: 5000, currency: 'RON' } as const;
    expect(depositAmount(fixed, 35000, 'RON')).toBe(5000);
    // a 30-lei service: the deposit is the price, not 50 lei
    expect(depositAmount(fixed, 3000, 'RON')).toBe(3000);
  });

  it('a fixed amount asks nothing for a service in the other currency', () => {
    expect(depositAmount({ kind: 'fixed', amountMinor: 5000, currency: 'RON' }, 10000, 'EUR')).toBe(
      null,
    );
  });

  it('a percentage of the lowest price, rounded to the whole unit, in the service currency', () => {
    const p20 = { kind: 'percent', percent: 20 } as const;
    // the example of the design: 350 lei → 70 lei
    expect(depositAmount(p20, 35000, 'RON')).toBe(7000);
    // 20% of 123 lei = 24.60 → 25 lei
    expect(depositAmount(p20, 12300, 'RON')).toBe(2500);
    expect(depositAmount(p20, 8000, 'EUR')).toBe(1600);
  });

  it('a free service, or a deposit under the Stripe minimum, asks nothing', () => {
    expect(depositAmount({ kind: 'percent', percent: 50 }, 0, 'RON')).toBe(null);
    // 10% of 15 lei = 1.50 → 2 lei: exactly the minimum
    expect(depositAmount({ kind: 'percent', percent: 10 }, 1500, 'RON')).toBe(200);
    // 10% of 10 lei = 1 leu: under 2 lei
    expect(depositAmount({ kind: 'percent', percent: 10 }, 1000, 'RON')).toBe(null);
    // EUR: 0.50 is the minimum; a 4 EUR service at 10% → 0 (rounded) → none
    expect(depositAmount({ kind: 'percent', percent: 10 }, 400, 'EUR')).toBe(null);
    // a fixed 2 EUR on a 1 EUR service → 1 EUR (above 0.50); on a 0.40 EUR service → none
    expect(depositAmount({ kind: 'fixed', amountMinor: 200, currency: 'EUR' }, 100, 'EUR')).toBe(
      100,
    );
    expect(depositAmount({ kind: 'fixed', amountMinor: 200, currency: 'EUR' }, 40, 'EUR')).toBe(
      null,
    );
  });
});

// Lot B.22c: the fees (decisions of the founder, 02.12.2026).
describe('feeAmount', () => {
  it('fixed in the business currency, capped at the price; nothing in the other currency', () => {
    const fixed = { kind: 'fixed', amountMinor: 10000, currency: 'RON' } as const;
    expect(feeAmount(fixed, 35000, 'RON')).toBe(10000);
    expect(feeAmount(fixed, 6000, 'RON')).toBe(6000);
    expect(feeAmount(fixed, 6000, 'EUR')).toBe(null);
  });

  it('a percentage of the price, to the whole unit, up to 100%; free → none', () => {
    expect(feeAmount({ kind: 'percent', percent: 100 }, 12345, 'RON')).toBe(12345);
    expect(feeAmount({ kind: 'percent', percent: 30 }, 12300, 'RON')).toBe(3700);
    expect(feeAmount({ kind: 'percent', percent: 10 }, 400, 'EUR')).toBe(null);
    expect(feeAmount({ kind: 'percent', percent: 50 }, 0, 'RON')).toBe(null);
  });
});

describe('lateCancelSplit', () => {
  it('the fee off keeps the whole deposit; a smaller fee sends the rest back', () => {
    expect(lateCancelSplit(7000, null)).toEqual({ keptMinor: 7000, refundMinor: 0 });
    expect(lateCancelSplit(7000, 5000)).toEqual({ keptMinor: 5000, refundMinor: 2000 });
    expect(lateCancelSplit(7000, 10000)).toEqual({ keptMinor: 7000, refundMinor: 0 });
  });
});
