/*
 * Lot B.22b — how much deposit a service asks (decisions of the founder, 02.12.2026). Pure, without
 * the database or Stripe: the server uses it when the appointment is made, the screens (through
 * @ventora/booking/ui) for „Avans {amount}” and the example of the percentage.
 *
 *   * a fixed amount is in the business's currency only: a service in the other currency asks no
 *     deposit with a fixed amount (with a percentage it does, in its own currency, S123-2);
 *   * a percentage (10–50%) is of the lowest price („de la”, a range: the minimum), rounded to the
 *     unit (a whole leu / euro);
 *   * a free service asks none; the fixed amount never exceeds the price;
 *   * below Stripe's minimum charge (2 lei / 0.50 EUR) no deposit is asked.
 */

export type DepositCurrency = 'RON' | 'EUR';

export type DepositRule =
  | { kind: 'fixed'; amountMinor: number; currency: DepositCurrency }
  | { kind: 'percent'; percent: number };

/** Stripe's minimum charge (minor units); the same values as STRIPE_MINIMUM_MINOR in core/billing. */
export const DEPOSIT_MINIMUM_MINOR: Record<DepositCurrency, number> = { RON: 200, EUR: 50 };

export const DEPOSIT_LIMITS = {
  percent: { min: 10, max: 50 },
  /** The fixed amount, in minor units (2 lei … 100 000 lei). */
  amountMinor: { min: 200, max: 10_000_000 },
  /** S116-D5: the time held while the client pays. */
  holdMinutes: 15,
} as const;

/**
 * The deposit of a service with this price (its lowest price, in its currency), in minor units of
 * that currency; null when none is asked.
 */
export function depositAmount(
  rule: DepositRule,
  priceMinor: number,
  currency: DepositCurrency,
): number | null {
  if (!Number.isInteger(priceMinor) || priceMinor <= 0) return null;
  let amount: number;
  if (rule.kind === 'fixed') {
    if (rule.currency !== currency) return null;
    amount = Math.min(rule.amountMinor, priceMinor);
  } else {
    // to the whole unit, never above the price
    amount = Math.min(Math.round((priceMinor * rule.percent) / 100 / 100) * 100, priceMinor);
  }
  return amount >= DEPOSIT_MINIMUM_MINOR[currency] ? amount : null;
}
