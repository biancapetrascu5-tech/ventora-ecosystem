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

/*
 * Lot B.22c — how much a late-cancellation or no-show fee is (decisions of the founder, 02.12.2026):
 * a fixed amount (the business's currency only, as the deposit) or a percentage of the price
 * (10–100%, rounded to the unit), never above the price; a free appointment takes no fee. No Stripe
 * minimum: a fee is kept from the deposit or left as a balance, never charged to a card.
 */

export const FEE_LIMITS = {
  percent: { min: 10, max: 100 },
  /** The fixed amount, in minor units (1 leu … 100 000 lei). */
  amountMinor: { min: 100, max: 10_000_000 },
} as const;

/** The fee on an appointment with this price (in its currency), in minor units; null when none. */
export function feeAmount(
  rule: DepositRule,
  priceMinor: number,
  currency: DepositCurrency,
): number | null {
  if (!Number.isInteger(priceMinor) || priceMinor <= 0) return null;
  let amount: number;
  if (rule.kind === 'fixed') {
    if (rule.currency !== currency) return null;
    amount = Math.min(rule.amountMinor, priceMinor);
  } else if (rule.percent >= 100) {
    // „100%” is the price itself, never rounded below it
    amount = priceMinor;
  } else {
    amount = Math.min(Math.round((priceMinor * rule.percent) / 100 / 100) * 100, priceMinor);
  }
  return amount > 0 ? amount : null;
}

/**
 * The client cancels late, with `paidMinor` paid online: what is kept and what goes back. The fee
 * off (null) → the whole deposit is kept (the policy shown to the client); a fee → kept up to it,
 * the part above it back. The rest of a fee above the deposit is not here (the team decides).
 */
export function lateCancelSplit(
  paidMinor: number,
  feeMinor: number | null,
): { keptMinor: number; refundMinor: number } {
  const kept = feeMinor === null ? paidMinor : Math.min(paidMinor, feeMinor);
  return { keptMinor: kept, refundMinor: paidMinor - kept };
}
