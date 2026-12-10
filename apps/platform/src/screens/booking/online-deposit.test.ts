import { describe, expect, it } from 'vitest';
import type { OnlineDepositData } from '@/server/booking-online-actions';
import { depositRows, riskOf, type DepositTexts } from './online-deposit';

const x: DepositTexts = {
  servicesV: (n, list) => `${n} servicii: ${list}`,
  servicesAll: 'Toate serviciile',
  amountV: (p) => `${p} din preț`,
  percent: (n) => `${n}%`,
  money: (m, c) => `${m / 100} ${c === 'RON' ? 'lei' : 'EUR'}`,
};

const base: OnlineDepositData = {
  enabled: true,
  kind: 'percent',
  amountMinor: null,
  percent: 30,
  scope: 'chosen',
  services: ['Vopsit', 'Balayage'],
  currency: 'RON',
  highRisk: false,
};

describe('depositRows', () => {
  it('without Stripe: the Notice, whatever is set', () => {
    expect(depositRows(base, false, x)).toEqual({ kind: 'noStripe' });
  });
  it('not readable (no booking:settings): nothing', () => {
    expect(depositRows(null, null, x)).toBeNull();
  });
  it('turned off: the off line', () => {
    expect(depositRows({ ...base, enabled: false }, true, x)).toEqual({ kind: 'off' });
  });
  it('a percentage on chosen services, like the design; no card, no fee (B.22c)', () => {
    expect(depositRows(base, true, x)).toEqual({
      kind: 'rows',
      services: '2 servicii: Vopsit, Balayage',
      amount: '30% din preț',
      card: null,
      fee: null,
    });
  });
  it('a fixed amount on every service', () => {
    const r = depositRows({ ...base, kind: 'fixed', amountMinor: 5000, scope: 'all' }, true, x);
    expect(r).toMatchObject({ services: 'Toate serviciile', amount: '50 lei' });
  });
});

describe('riskOf', () => {
  it('the note off wins', () => {
    expect(riskOf(false, base, true)).toEqual({ kind: 'noteOff' });
  });
  it('the switch with the value set', () => {
    expect(riskOf(true, base, true)).toEqual({ kind: 'switch', on: true });
  });
  it('not readable: nothing', () => {
    expect(riskOf(true, null, false)).toBeNull();
  });
});
