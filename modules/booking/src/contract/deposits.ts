import { authorize } from '@ventora/access';
import type { TenantContext } from '@ventora/access';
import {
  getDepositSettingsInOrg,
  handleDepositEvent,
  resumeDepositInOrg,
  runDepositExpiryJob,
  setDepositSettingsInOrg,
  type DepositExpiryReport,
  type DepositKind,
  type DepositPayment,
  type DepositRefund,
  type DepositScope,
  type DepositSettings,
  type SettleOutcome,
} from '../server/deposits';
import { resolveManageLink } from '../server/manage';
import {
  DEPOSIT_LIMITS,
  DEPOSIT_MINIMUM_MINOR,
  depositAmount,
  type DepositCurrency,
  type DepositRule,
} from '../server/deposit-amount';

/*
 * Lot B.22b — the public contract of the deposit (Setări · „Plăți și avans”, BookingPayments S116 d;
 * BookingDeposit S116 b). The settings with booking:settings; turning the deposit on needs the
 * salon's Stripe account active (Conflict('stripe_not_active')). The payment itself starts in
 * verifyPublicBooking (status 'awaiting_payment' + `payment`); the client resumes it from their link.
 */

type Session = { sessionToken: string };

const settings = (params: Session): Promise<TenantContext> =>
  authorize({
    sessionToken: params.sessionToken,
    applicationId: 'booking',
    permission: 'booking:settings',
  });

/** The deposit as it is set (with whether Stripe is active and the business's currency). */
export async function getDepositSettings(params: Session): Promise<DepositSettings> {
  return getDepositSettingsInOrg(await settings(params));
}

export type SetDepositSettingsParams = Session & {
  enabled?: boolean;
  kind?: DepositKind;
  /** The fixed amount in minor units of the business's currency (2–100 000), or null. */
  amountMinor?: number | null;
  /** 10–50, or null. */
  percent?: number | null;
  scope?: DepositScope;
  highRisk?: boolean;
  refund?: DepositRefund;
  /** „Doar serviciile alese”: replaces the chosen services. */
  serviceIds?: string[];
};

/** „Salvează” (a field left out keeps its value). */
export async function setDepositSettings(
  params: SetDepositSettingsParams,
): Promise<DepositSettings> {
  const { sessionToken, ...input } = params;
  return setDepositSettingsInOrg(await settings({ sessionToken }), input);
}

/**
 * „Programarea așteaptă plata avansului”: from the client's link (B.11b), the Payment Element again
 * while the time is held; null when nothing is left to pay (paid, expired or cancelled).
 */
export async function resumePublicDeposit(params: {
  slug: string;
  token: string;
}): Promise<DepositPayment | null> {
  const { p, appointmentId } = await resolveManageLink(params.slug, params.token);
  return resumeDepositInOrg(p.ctx.organizationId, appointmentId);
}

/** The Connect payment webhook and the job booking.deposit-expiry (no session). */
export { handleDepositEvent, runDepositExpiryJob };
export { DEPOSIT_LIMITS, DEPOSIT_MINIMUM_MINOR, depositAmount };
export type {
  DepositCurrency,
  DepositExpiryReport,
  DepositKind,
  DepositPayment,
  DepositRefund,
  DepositRule,
  DepositScope,
  DepositSettings,
  SettleOutcome,
};
