import type { DepositPayment } from '@ventora/booking';

/* Lotul B.22b — datele Payment Element pentru pagina publică: Stripe.js pornește cu cheia publică a
   platformei și contul salonului (plăți directe), apoi clientSecret-ul sesiunii. Fără obiecte Date
   spre pagină. Cheia publică e publică prin natura ei; o pune fondatoarea (STRIPE_PUBLISHABLE_KEY). */

export type DepositPaymentData = {
  clientSecret: string;
  stripeAccountId: string;
  /** null până când fondatoarea pune STRIPE_PUBLISHABLE_KEY: pagina nu poate porni plata. */
  publishableKey: string | null;
  amountMinor: number;
  currency: 'RON' | 'EUR';
  /** ISO instant; the page shows it as „Păstrăm ora până la {until}”. */
  dueAt: string;
};

export function toDepositPaymentData(p: DepositPayment): DepositPaymentData {
  return {
    clientSecret: p.clientSecret,
    stripeAccountId: p.stripeAccountId,
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
    amountMinor: p.amountMinor,
    currency: p.currency,
    dueAt: p.dueAt.toISOString(),
  };
}
