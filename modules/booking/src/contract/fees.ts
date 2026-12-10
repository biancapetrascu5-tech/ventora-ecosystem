import { authorize, checkRolePermission } from '@ventora/access';
import type { TenantContext } from '@ventora/access';
import {
  chargeFeeInOrg,
  getFeeSettingsInOrg,
  setFeeSettingsInOrg,
  type FeeChoice,
  type FeeKind,
  type FeeOutcome,
  type FeeSetting,
  type FeeSettings,
} from '../server/fees';
import { FEE_LIMITS, feeAmount } from '../server/deposit-amount';

/*
 * Lot B.22c — the public contract of the late-cancellation and no-show fees (Setări · „Plăți și
 * avans”, BookingMoney S127). The settings with booking:settings; the choice after „Nu a venit” (and
 * the rest of a late-cancellation fee as a balance) with booking:write, a member only on their own
 * appointments (like „Încasează”). The refunds of a cancellation go by themselves (cancelAppointment);
 * „Rambursează…” on a payment made online goes to the card (recordRefund).
 *
 * Errors: InvalidInput (lateCancel.*, noShow.*: invalid | required; choice); Conflict
 * (fee_not_applicable, fee_already_set, no_fee_set); ResourceNotFound; Forbidden; AppNotEnabled.
 */

type Session = { sessionToken: string };

const auth = (params: Session, permission: string): Promise<TenantContext> =>
  authorize({ sessionToken: params.sessionToken, applicationId: 'booking', permission });

/** The two fees as they are set (with the business's currency). */
export async function getFeeSettings(params: Session): Promise<FeeSettings> {
  return getFeeSettingsInOrg(await auth(params, 'booking:settings'));
}

export type FeeSettingParams = {
  enabled?: boolean;
  kind?: FeeKind;
  /** The fixed amount in minor units of the business's currency (1–100 000), or null. */
  amountMinor?: number | null;
  /** 10–100, or null. */
  percent?: number | null;
};

export type SetFeeSettingsParams = Session & {
  lateCancel?: FeeSettingParams;
  noShow?: FeeSettingParams;
};

/** „Salvează” (a field left out keeps its value). */
export async function setFeeSettings(params: SetFeeSettingsParams): Promise<FeeSettings> {
  const ctx = await auth(params, 'booking:settings');
  return setFeeSettingsInOrg(ctx, { lateCancel: params.lateCancel, noShow: params.noShow });
}

export type ChargeAppointmentFeeParams = Session & { appointmentId: string; choice: FeeChoice };

/**
 * After „Nu a venit”: 'fee' (from the deposit, the rest a balance) or 'none' (the deposit back).
 * On a late cancellation by the client: 'fee' leaves the rest of the fee above the deposit as a
 * balance.
 */
export async function chargeAppointmentFee(
  params: ChargeAppointmentFeeParams,
): Promise<FeeOutcome> {
  const ctx = await auth(params, 'booking:write');
  const all =
    ctx.role !== 'support' && (await checkRolePermission(ctx.role, 'booking', 'booking:admin'));
  return chargeFeeInOrg(ctx, all ? 'all' : 'own', params.appointmentId, params.choice);
}

export { FEE_LIMITS, feeAmount };
export type { FeeChoice, FeeKind, FeeOutcome, FeeSetting, FeeSettings };
