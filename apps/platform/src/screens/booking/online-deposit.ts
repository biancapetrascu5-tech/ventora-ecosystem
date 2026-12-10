import type { OnlineDeposit, OnlineRisk } from '@ventora/booking/ui';
import type { OnlineDepositData } from '@/server/booking-online-actions';

/* Decision 7, screen 8 — „Avansul și garanția” and „Avans obligatoriu pentru «Risc ridicat»”
   (BookingOnlineSettings S146; data from B.22b, „Plăți și avans”). The card saved as a guarantee
   and the late-cancellation fee are not on the server yet (B.22c): their rows are not drawn. */

export type DepositTexts = {
  /** dep.servicesV: „{n} servicii: {list}” */
  servicesV: (n: number, list: string) => string;
  /** dep.servicesAll (PROPUS) */
  servicesAll: string;
  /** dep.amountV: „{percent} din preț” */
  amountV: (percent: string) => string;
  percent: (n: number) => string;
  money: (minor: number, currency: 'RON' | 'EUR') => string;
};

export function depositRows(
  d: OnlineDepositData | null,
  stripeReady: boolean | null,
  x: DepositTexts,
): OnlineDeposit | null {
  if (stripeReady === false) return { kind: 'noStripe' };
  if (!d) return null;
  if (!d.enabled) return { kind: 'off' };
  const amount =
    d.kind === 'percent'
      ? x.amountV(x.percent(d.percent ?? 0))
      : x.money(d.amountMinor ?? 0, d.currency);
  const services =
    d.scope === 'all' ? x.servicesAll : x.servicesV(d.services.length, d.services.join(', '));
  return { kind: 'rows', services, amount, card: null, fee: null };
}

/** The switch when the behavior note is on and the deposit is readable; else the note-off line. */
export function riskOf(
  behaviorNote: boolean,
  deposit: OnlineDepositData | null,
  on: boolean,
): OnlineRisk | null {
  if (!behaviorNote) return { kind: 'noteOff' };
  return deposit ? { kind: 'switch', on } : null;
}
