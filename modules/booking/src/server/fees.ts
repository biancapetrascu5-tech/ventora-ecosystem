import type { PoolClient } from 'pg';
import type { TenantContext } from '@ventora/access';
import { AuditActions } from '@ventora/audit';
import { getCatalogForOrg } from '@ventora/commercial';
import { Conflict, Forbidden, InvalidInput, ResourceNotFound } from '@ventora/errors';
import { hubOnly } from './actor';
import { audit, tx } from './appointments';
import { FEE_LIMITS, feeAmount, type DepositCurrency } from './deposit-amount';
import { feeRule, insertFee, onlinePayments, queueRefunds, sendPendingRefunds } from './refunds';
import { isUuid } from './validation';

/*
 * Lot B.22c — the late-cancellation and no-show fees (BOOKING.md B.22, §7.1d, C-B-8; design
 * BookingMoney, BookingSettings, S127). Decisions of the founder (02.12.2026):
 *   * two fees, each on / off, a fixed amount (the business's currency) or 10–100% of the price,
 *     never above the price (Setări · „Plăți și avans”);
 *   * no card is kept (S116-D6): a fee is taken from what the client paid online, the rest is a
 *     balance of the appointment (what is due on a cancelled / „Nu a venit” appointment is the sum
 *     of its fees, payments.ts), never charged to a card;
 *   * the client cancels late → the deposit kept up to the fee automatically (refunds.ts); the rest
 *     of the fee above it a balance only if the team says so (here, choice 'fee');
 *   * „Nu a venit” → the team chooses (the dialog of BookingMoney): the fee (from the deposit, the
 *     rest a balance, the part of the deposit above the fee back to the card) or no fee (everything
 *     paid online back). One choice per appointment.
 *
 * The fees are never charged automatically beyond the deposit (BookingMoney, DE DECIS S127: the team
 * confirms each time).
 */

export type FeeKind = 'fixed' | 'percent';

export type FeeSetting = {
  enabled: boolean;
  kind: FeeKind;
  /** The fixed amount, in minor units of the business's currency, or null. */
  amountMinor: number | null;
  /** 10–100, or null. */
  percent: number | null;
};

export type FeeSettings = {
  lateCancel: FeeSetting;
  noShow: FeeSetting;
  /** The business's currency: the one of the fixed amounts. */
  currency: DepositCurrency;
  updatedAt: Date | null;
};

type Row = {
  late_enabled: boolean;
  late_kind: FeeKind;
  late_amount_minor: number | null;
  late_percent: number | null;
  no_show_enabled: boolean;
  no_show_kind: FeeKind;
  no_show_amount_minor: number | null;
  no_show_percent: number | null;
  updated_at: Date;
};

const OFF: FeeSetting = { enabled: false, kind: 'fixed', amountMinor: null, percent: null };

async function readRow(client: PoolClient): Promise<Row | null> {
  const { rows } = await client.query<Row>(
    `SELECT late_enabled, late_kind, late_amount_minor, late_percent, no_show_enabled, no_show_kind,
            no_show_amount_minor, no_show_percent, updated_at
       FROM booking.fee_settings`,
  );
  return rows[0] ?? null;
}

function toSettings(row: Row | null, currency: DepositCurrency): FeeSettings {
  if (!row) return { lateCancel: OFF, noShow: OFF, currency, updatedAt: null };
  return {
    lateCancel: {
      enabled: row.late_enabled,
      kind: row.late_kind,
      amountMinor: row.late_amount_minor,
      percent: row.late_percent,
    },
    noShow: {
      enabled: row.no_show_enabled,
      kind: row.no_show_kind,
      amountMinor: row.no_show_amount_minor,
      percent: row.no_show_percent,
    },
    currency,
    updatedAt: row.updated_at,
  };
}

async function businessCurrency(organizationId: string): Promise<DepositCurrency> {
  const catalog = await getCatalogForOrg(organizationId);
  return catalog.currency === 'EUR' ? 'EUR' : 'RON';
}

/** Setări · „Plăți și avans”: the two fees as they are set. */
export async function getFeeSettingsInOrg(ctx: TenantContext): Promise<FeeSettings> {
  hubOnly(ctx);
  const [row, currency] = await Promise.all([
    tx(ctx, (client) => readRow(client), true),
    businessCurrency(ctx.organizationId),
  ]);
  return toSettings(row, currency);
}

export type FeeSettingInput = {
  enabled?: unknown;
  kind?: unknown;
  amountMinor?: unknown;
  percent?: unknown;
};

function nextSetting(field: string, current: FeeSetting, input: unknown): FeeSetting {
  if (input === undefined) return current;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new InvalidInput(field, 'invalid');
  }
  const i = input as FeeSettingInput;
  const next: FeeSetting = { ...current };
  if (i.enabled !== undefined) {
    if (typeof i.enabled !== 'boolean') throw new InvalidInput(`${field}.enabled`, 'invalid');
    next.enabled = i.enabled;
  }
  if (i.kind !== undefined) {
    if (i.kind !== 'fixed' && i.kind !== 'percent') {
      throw new InvalidInput(`${field}.kind`, 'invalid');
    }
    next.kind = i.kind;
  }
  if (i.amountMinor !== undefined) {
    next.amountMinor = intOrNull(
      `${field}.amountMinor`,
      i.amountMinor,
      FEE_LIMITS.amountMinor.min,
      FEE_LIMITS.amountMinor.max,
    );
  }
  if (i.percent !== undefined) {
    next.percent = intOrNull(
      `${field}.percent`,
      i.percent,
      FEE_LIMITS.percent.min,
      FEE_LIMITS.percent.max,
    );
  }
  if (next.enabled && next.kind === 'fixed' && next.amountMinor === null) {
    throw new InvalidInput(`${field}.amountMinor`, 'required');
  }
  if (next.enabled && next.kind === 'percent' && next.percent === null) {
    throw new InvalidInput(`${field}.percent`, 'required');
  }
  return next;
}

function intOrNull(field: string, value: unknown, min: number, max: number): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new InvalidInput(field, 'invalid');
  }
  return value;
}

/**
 * Saves the fees; a field left out keeps its value. The fixed amounts are in the business's
 * currency (kept with the row: an appointment in the other currency takes no fixed fee).
 */
export async function setFeeSettingsInOrg(
  ctx: TenantContext,
  input: { lateCancel?: unknown; noShow?: unknown },
): Promise<FeeSettings> {
  hubOnly(ctx);
  const currency = await businessCurrency(ctx.organizationId);
  await tx(ctx, async (client, exec) => {
    const current = toSettings(await readRow(client), currency);
    const late = nextSetting('lateCancel', current.lateCancel, input.lateCancel);
    const noShow = nextSetting('noShow', current.noShow, input.noShow);
    await client.query(
      `INSERT INTO booking.fee_settings
         (organization_id, late_enabled, late_kind, late_amount_minor, late_percent,
          no_show_enabled, no_show_kind, no_show_amount_minor, no_show_percent, currency,
          updated_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (organization_id) DO UPDATE
         SET late_enabled = EXCLUDED.late_enabled, late_kind = EXCLUDED.late_kind,
             late_amount_minor = EXCLUDED.late_amount_minor, late_percent = EXCLUDED.late_percent,
             no_show_enabled = EXCLUDED.no_show_enabled, no_show_kind = EXCLUDED.no_show_kind,
             no_show_amount_minor = EXCLUDED.no_show_amount_minor,
             no_show_percent = EXCLUDED.no_show_percent, currency = EXCLUDED.currency,
             updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()`,
      [
        ctx.organizationId,
        late.enabled,
        late.kind,
        late.amountMinor,
        late.percent,
        noShow.enabled,
        noShow.kind,
        noShow.amountMinor,
        noShow.percent,
        currency,
        ctx.userId,
      ],
    );
    await audit(
      exec,
      ctx,
      AuditActions.bookingSettingsUpdated,
      'booking_settings',
      ctx.organizationId,
      { fees: { lateCancel: late, noShow } },
    );
  });
  return getFeeSettingsInOrg(ctx);
}

// ── the fee of an appointment ───────────────────────────────────────────────────────────────

/**
 * 'fee': the fee is taken (from what was paid online; the rest a balance; the part paid above it
 * back to the card). 'none': no fee (for „Nu a venit”: everything paid online back).
 */
export type FeeChoice = 'fee' | 'none';

export type FeeOutcome = {
  kind: 'late_cancel' | 'no_show';
  /** The fee written now (minor units), or 0. */
  feeMinor: number;
  /** What goes back to the card (queued and sent now; the job retries a failure). */
  refundMinor: number;
};

type AppointmentForFee = {
  id: string;
  client_id: string;
  currency: string;
  price_minor: number;
  status: string;
  cancelled_by: 'client' | 'business' | null;
  cancel_late: boolean | null;
  staff_user_id: string;
};

/**
 * „Nu a venit” (the dialog after marking it) or the rest of a late-cancellation fee as a balance.
 * A member only on their own appointments (`scope: 'own'`). Conflict: fee_not_applicable (not a
 * „Nu a venit” nor a late cancellation by the client), fee_already_set (chosen before), no_fee_set
 * (the fee is off and nothing was paid to keep).
 */
export async function chargeFeeInOrg(
  ctx: TenantContext,
  scope: 'all' | 'own',
  appointmentIdRaw: unknown,
  choiceRaw: unknown,
): Promise<FeeOutcome> {
  hubOnly(ctx);
  if (!isUuid(appointmentIdRaw)) throw new ResourceNotFound();
  const appointmentId = appointmentIdRaw;
  if (choiceRaw !== 'fee' && choiceRaw !== 'none') throw new InvalidInput('choice', 'invalid');
  const choice: FeeChoice = choiceRaw;
  const outcome = await tx(ctx, async (client, exec) => {
    const a = (
      await client.query<AppointmentForFee>(
        `SELECT a.id, a.client_id, a.currency, a.price_minor, a.status, a.cancelled_by,
                a.cancel_late, m.user_id AS staff_user_id
           FROM booking.appointment a JOIN booking.staff_member m ON m.id = a.staff_member_id
          WHERE a.id = $1
            FOR UPDATE OF a`,
        [appointmentId],
      )
    ).rows[0];
    if (!a) throw new ResourceNotFound();
    if (scope === 'own' && a.staff_user_id !== ctx.userId) throw new Forbidden();
    const kind =
      a.status === 'no_show'
        ? ('no_show' as const)
        : a.status === 'cancelled' && a.cancelled_by === 'client' && a.cancel_late === true
          ? ('late_cancel' as const)
          : null;
    if (!kind) throw new Conflict('fee_not_applicable');
    const currency = a.currency.trim() as DepositCurrency;
    const rule = await feeRule(client, kind);
    const fee = rule ? feeAmount(rule, a.price_minor, currency) : null;
    const written = Number(
      (
        await client.query<{ total: string }>(
          `SELECT COALESCE(sum(amount_minor), 0) AS total FROM booking.appointment_fee
            WHERE appointment_id = $1 AND kind = $2`,
          [a.id, kind],
        )
      ).rows[0]!.total,
    );
    const payments = await onlinePayments(client, a.id);
    const paid = payments.reduce((sum, p) => sum + p.refundableMinor, 0);
    let result: FeeOutcome;
    if (kind === 'no_show') {
      const decided = (
        await client.query(
          `SELECT 1 FROM booking.stripe_refund
            WHERE appointment_id = $1 AND reason IN ('no_fee', 'fee_excess') LIMIT 1`,
          [a.id],
        )
      ).rows[0];
      if (written > 0 || decided) throw new Conflict('fee_already_set');
      if (choice === 'none') {
        const refund = await queueRefunds(
          client,
          ctx.organizationId,
          a.id,
          payments,
          paid,
          'no_fee',
          ctx.userId,
        );
        result = { kind, feeMinor: 0, refundMinor: refund };
      } else {
        // the fee off: the deposit is the fee (the policy shown to the client)
        const amount = fee ?? paid;
        if (amount <= 0) throw new Conflict('no_fee_set');
        await insertFee(client, ctx.organizationId, a, kind, amount, ctx.userId);
        const excess = Math.max(0, paid - amount);
        const refund =
          excess > 0
            ? await queueRefunds(
                client,
                ctx.organizationId,
                a.id,
                payments,
                excess,
                'fee_excess',
                ctx.userId,
              )
            : 0;
        result = { kind, feeMinor: amount, refundMinor: refund };
      }
    } else {
      // late cancellation: the deposit was settled at the cancellation; only the rest of the fee
      if (choice === 'none') return { kind, feeMinor: 0, refundMinor: 0 };
      if (fee === null) throw new Conflict('no_fee_set');
      const rest = fee - written;
      if (rest <= 0) throw new Conflict('fee_already_set');
      await insertFee(client, ctx.organizationId, a, kind, rest, ctx.userId);
      result = { kind, feeMinor: rest, refundMinor: 0 };
    }
    await audit(exec, ctx, AuditActions.bookingAppointmentUpdated, 'booking_appointment', a.id, {
      fee: { kind, choice, feeMinor: result.feeMinor, refundMinor: result.refundMinor },
    });
    return result;
  });
  if (outcome.refundMinor > 0) {
    await sendPendingRefunds(ctx.organizationId, appointmentId).catch(() => undefined);
  }
  return outcome;
}
