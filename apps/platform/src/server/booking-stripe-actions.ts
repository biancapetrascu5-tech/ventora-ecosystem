'use server';

import './access-config';
import { headers } from 'next/headers';
import {
  disconnectStripe,
  getDepositSettings,
  getStripeConnection,
  refreshStripeConnection,
  setDepositSettings,
  startStripeConnection,
  chargeAppointmentFee,
  getFeeSettings,
  setFeeSettings,
  type DepositSettings,
  type FeeChoice,
  type FeeOutcome,
  type FeeSettings,
  type SetDepositSettingsParams,
  type SetFeeSettingsParams,
  type StripeConnection,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import { reportActionError } from './report-error';

/* Lotul B.22a — EasyBook · Setări · „Plăți și avans” (BookingPayments, S116 d): contul Stripe al
   salonului. Afacerea și persoana vin doar din sesiune; contractele încep cu authorize()
   (booking:settings), iar conectarea și deconectarea sunt doar ale proprietarului. Ecranul îl leagă
   agentul UI. */

/**
 * B.22b: 'stripe_not_active' („Pornește Stripe întâi”), 'invalid' with the field that is wrong.
 * B.22c: 'fee_not_applicable' (not „Nu a venit” nor a late cancellation), 'fee_already_set',
 * 'no_fee_set' (the fee is off and nothing was paid to keep).
 */
export type PaymentsActionError =
  | 'forbidden'
  | 'failed'
  | 'stripe_not_active'
  | 'invalid'
  | 'fee_not_applicable'
  | 'fee_already_set'
  | 'no_fee_set';

const CONFLICTS = new Set<string>([
  'stripe_not_active',
  'fee_not_applicable',
  'fee_already_set',
  'no_fee_set',
]);
export type PaymentsActionResult<T> =
  { ok: true; value: T } | { ok: false; error: PaymentsActionError; field?: string };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function run<T>(
  action: string,
  fn: (token: string) => Promise<T>,
): Promise<PaymentsActionResult<T>> {
  const session = await getSession(await headers());
  if (!session?.token) return { ok: false, error: 'forbidden' };
  try {
    return { ok: true, value: await fn(session.token) };
  } catch (err) {
    reportActionError(action, err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'FORBIDDEN' || code === 'NOT_AUTHENTICATED' || code === 'APP_NOT_ENABLED')
      return { ok: false, error: 'forbidden' };
    if (code === 'CONFLICT' && CONFLICTS.has((err as Error).message))
      return { ok: false, error: (err as Error).message as PaymentsActionError };
    if (code === 'INVALID_INPUT')
      return { ok: false, error: 'invalid', field: (err as { field?: string }).field };
    return { ok: false, error: 'failed' };
  }
}

export async function readStripeConnection(): Promise<PaymentsActionResult<StripeConnection>> {
  return run('booking.payments.stripe.read', (sessionToken) =>
    getStripeConnection({ sessionToken }),
  );
}

/** „Conectează Stripe” / „Continuă” / „Rezolvă în Stripe”: the URL of Stripe's form. */
export async function connectStripeAction(): Promise<PaymentsActionResult<{ url: string }>> {
  return run('booking.payments.stripe.connect', (sessionToken) =>
    startStripeConnection({ sessionToken }),
  );
}

export async function disconnectStripeAction(): Promise<PaymentsActionResult<StripeConnection>> {
  return run('booking.payments.stripe.disconnect', (sessionToken) =>
    disconnectStripe({ sessionToken }),
  );
}

export async function refreshStripeConnectionAction(): Promise<
  PaymentsActionResult<StripeConnection>
> {
  return run('booking.payments.stripe.refresh', (sessionToken) =>
    refreshStripeConnection({ sessionToken }),
  );
}

// ── Lotul B.22b: avansul la rezervarea online ───────────────────────────────────────────────

export async function readDepositSettings(): Promise<PaymentsActionResult<DepositSettings>> {
  return run('booking.payments.deposit.read', (sessionToken) =>
    getDepositSettings({ sessionToken }),
  );
}

/** „Salvează” (bara de schimbări nesalvate): doar câmpurile trimise se schimbă. */
export async function saveDepositSettingsAction(
  input: Omit<SetDepositSettingsParams, 'sessionToken'>,
): Promise<PaymentsActionResult<DepositSettings>> {
  return run('booking.payments.deposit.save', (sessionToken) =>
    setDepositSettings({ sessionToken, ...input }),
  );
}

// ── Lotul B.22c: taxele de anulare târzie și de neprezentare ────────────────────────────────

export async function readFeeSettings(): Promise<PaymentsActionResult<FeeSettings>> {
  return run('booking.payments.fees.read', (sessionToken) => getFeeSettings({ sessionToken }));
}

/** „Salvează” (bara de schimbări nesalvate): doar câmpurile trimise se schimbă. */
export async function saveFeeSettingsAction(
  input: Omit<SetFeeSettingsParams, 'sessionToken'>,
): Promise<PaymentsActionResult<FeeSettings>> {
  return run('booking.payments.fees.save', (sessionToken) =>
    setFeeSettings({ sessionToken, ...input }),
  );
}

/**
 * Dialogul după „Nu a venit” (BookingMoney): 'fee' = reține din avans (restul sold restant), 'none' =
 * fără taxă (avansul înapoi pe card). La o anulare târzie: 'fee' lasă restul taxei ca sold restant.
 */
export async function chargeAppointmentFeeAction(
  appointmentId: string,
  choice: FeeChoice,
): Promise<PaymentsActionResult<FeeOutcome>> {
  return run('booking.payments.fees.charge', (sessionToken) =>
    chargeAppointmentFee({ sessionToken, appointmentId, choice }),
  );
}
