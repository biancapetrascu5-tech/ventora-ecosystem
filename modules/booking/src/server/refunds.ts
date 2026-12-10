import type { PoolClient } from 'pg';
import { AuditActions, appendAuditEventInTx } from '@ventora/audit';
import { getDepositGateway } from '@ventora/billing';
import { BookingPaymentRecordedV1 } from '@ventora/contracts';
import { uuidv7, writeOutboxEvent } from '@ventora/db-kit';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { queueDepositEmail } from './client-emails';
import { withBookingJobTx, withBookingTx } from './db';
import {
  feeAmount,
  lateCancelSplit,
  type DepositCurrency,
  type DepositRule,
} from './deposit-amount';

/*
 * Lot B.22c — the refunds to the card, through the salon's Stripe account (BOOKING.md B.22; design
 * BookingPayments, BookingMoney, S127). Decisions of the founder (02.12.2026):
 *   * the salon cancels → everything paid online back, in full, automatically;
 *   * the client cancels within the rule of the deposit (Setări · „Plăți și avans”: within the free
 *     cancellation | any time before) → in full;
 *   * the client cancels late → the deposit kept up to the late-cancellation fee (the whole deposit
 *     with the fee off), written as a fee of the appointment; the part above the fee back;
 *   * „Nu a venit” (fees.ts) and „Rambursează…” on a payment made online (payments.ts) use the same
 *     queue.
 *
 * A refund is first a row of booking.stripe_refund, written in the transaction that decides it (the
 * cancellation, the choice, „Rambursează…”), so a decision is never lost and never sent twice; it is
 * sent to Stripe after the commit (idempotency key = the row's id: sending it again returns the same
 * refund), then the refund of the appointment (B.21) is written with its Stripe refund id. The job
 * booking.deposit-expiry sends the rows still pending (a failure, a cancellation of a visit or a
 * series); an automatic one is tried MAX_ATTEMPTS times, then failed (Sentry, through the job).
 */

export type RefundReason = 'salon_cancel' | 'client_cancel' | 'fee_excess' | 'no_fee' | 'manual';

export const REFUND_LIMITS = { maxAttempts: 5 } as const;

/** A payment made online on the appointment and what of it can still go back. */
export type OnlinePayment = {
  id: string;
  currency: DepositCurrency;
  paymentIntentId: string;
  stripeAccountId: string;
  refundableMinor: number;
};

/**
 * The payments made online on an appointment, with what can still go back: the payment minus its
 * refunds written and minus the refunds still waiting. Under the caller's lock of the appointment.
 */
export async function onlinePayments(
  client: PoolClient,
  appointmentId: string,
): Promise<OnlinePayment[]> {
  const { rows } = await client.query<{
    id: string;
    currency: string;
    payment_intent_id: string;
    stripe_account_id: string;
    refundable: string;
  }>(
    `SELECT p.id, p.currency, p.stripe_payment_intent_id AS payment_intent_id, d.stripe_account_id,
            p.amount_minor
              - COALESCE((SELECT sum(r.amount_minor) FROM booking.appointment_payment r
                           WHERE r.refund_of_payment_id = p.id AND r.kind = 'refund'), 0)
              - COALESCE((SELECT sum(s.amount_minor) FROM booking.stripe_refund s
                           WHERE s.payment_id = p.id AND s.state = 'pending'), 0) AS refundable
       FROM booking.appointment_payment p
       JOIN booking.deposit_checkout d ON d.payment_intent_id = p.stripe_payment_intent_id
      WHERE p.appointment_id = $1 AND p.kind = 'payment' AND p.stripe_payment_intent_id IS NOT NULL
      ORDER BY p.recorded_at, p.id`,
    [appointmentId],
  );
  return rows.map((r) => ({
    id: r.id,
    currency: r.currency.trim() as DepositCurrency,
    paymentIntentId: r.payment_intent_id,
    stripeAccountId: r.stripe_account_id,
    refundableMinor: Math.max(0, Number(r.refundable)),
  }));
}

/** A refund decided: the waiting row (sent after the commit). Returns its id. */
export async function queueRefund(
  client: PoolClient,
  organizationId: string,
  appointmentId: string,
  payment: OnlinePayment,
  amountMinor: number,
  reason: RefundReason,
  requestedByUserId: string | null,
): Promise<string> {
  const id = uuidv7();
  await client.query(
    `INSERT INTO booking.stripe_refund
       (id, organization_id, appointment_id, payment_id, stripe_account_id, payment_intent_id,
        amount_minor, currency, reason, requested_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      organizationId,
      appointmentId,
      payment.id,
      payment.stripeAccountId,
      payment.paymentIntentId,
      amountMinor,
      payment.currency,
      reason,
      requestedByUserId,
    ],
  );
  return id;
}

/**
 * Spreads `amountMinor` over the online payments (the first ones first) and queues the refunds;
 * returns how much was queued (never more than what can go back).
 */
export async function queueRefunds(
  client: PoolClient,
  organizationId: string,
  appointmentId: string,
  payments: OnlinePayment[],
  amountMinor: number,
  reason: RefundReason,
  requestedByUserId: string | null,
): Promise<number> {
  let left = amountMinor;
  for (const p of payments) {
    if (left <= 0) break;
    const part = Math.min(left, p.refundableMinor);
    if (part <= 0) continue;
    await queueRefund(client, organizationId, appointmentId, p, part, reason, requestedByUserId);
    left -= part;
  }
  return amountMinor - left;
}

type FeeRow = {
  late_enabled: boolean;
  late_kind: 'fixed' | 'percent';
  late_amount_minor: number | null;
  late_percent: number | null;
  no_show_enabled: boolean;
  no_show_kind: 'fixed' | 'percent';
  no_show_amount_minor: number | null;
  no_show_percent: number | null;
  currency: string;
};

/** The rule of one fee as it is set, or null (off, or no settings). */
export async function feeRule(
  client: PoolClient,
  kind: 'late_cancel' | 'no_show',
): Promise<DepositRule | null> {
  const r = (
    await client.query<FeeRow>(
      `SELECT late_enabled, late_kind, late_amount_minor, late_percent, no_show_enabled,
              no_show_kind, no_show_amount_minor, no_show_percent, currency
         FROM booking.fee_settings`,
    )
  ).rows[0];
  if (!r) return null;
  const currency = r.currency.trim() as DepositCurrency;
  const [enabled, k, amount, percent] =
    kind === 'late_cancel'
      ? [r.late_enabled, r.late_kind, r.late_amount_minor, r.late_percent]
      : [r.no_show_enabled, r.no_show_kind, r.no_show_amount_minor, r.no_show_percent];
  if (!enabled) return null;
  if (k === 'percent' && percent !== null) return { kind: 'percent', percent };
  if (k === 'fixed' && amount !== null) return { kind: 'fixed', amountMinor: amount, currency };
  return null;
}

/** A fee written on the appointment (insert only). */
export async function insertFee(
  client: PoolClient,
  organizationId: string,
  a: { id: string; client_id: string; currency: string },
  kind: 'late_cancel' | 'no_show',
  amountMinor: number,
  createdByUserId: string | null,
): Promise<string> {
  const id = uuidv7();
  await client.query(
    `INSERT INTO booking.appointment_fee
       (id, organization_id, appointment_id, client_id, kind, amount_minor, currency,
        created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, organizationId, a.id, a.client_id, kind, amountMinor, a.currency.trim(), createdByUserId],
  );
  return id;
}

/**
 * The money of a cancellation, in its transaction (cancelRow), the appointment locked and already
 * cancelled: what was paid online goes back or is kept by the rules above. Nothing paid online →
 * nothing. Returns how much was queued back and how much was kept as a fee.
 */
export async function settleCancellationMoney(
  client: PoolClient,
  organizationId: string,
  a: {
    id: string;
    client_id: string;
    currency: string;
    price_minor: number;
    starts_at: Date;
    cancelled_at: Date | null;
    cancel_late: boolean | null;
  },
  by: 'client' | 'business',
): Promise<{ refundMinor: number; keptMinor: number }> {
  const payments = await onlinePayments(client, a.id);
  const paid = payments.reduce((sum, p) => sum + p.refundableMinor, 0);
  if (paid <= 0) return { refundMinor: 0, keptMinor: 0 };
  if (by === 'business') {
    const refund = await queueRefunds(
      client,
      organizationId,
      a.id,
      payments,
      paid,
      'salon_cancel',
      null,
    );
    return { refundMinor: refund, keptMinor: 0 };
  }
  const rule = (
    await client.query<{ refund: 'window' | 'before' }>(
      `SELECT refund FROM booking.deposit_settings`,
    )
  ).rows[0]?.refund;
  const cancelledAt = a.cancelled_at ?? new Date();
  const free =
    (rule ?? 'window') === 'before'
      ? cancelledAt.getTime() < a.starts_at.getTime()
      : a.cancel_late === false;
  if (free) {
    const refund = await queueRefunds(
      client,
      organizationId,
      a.id,
      payments,
      paid,
      'client_cancel',
      null,
    );
    return { refundMinor: refund, keptMinor: 0 };
  }
  const currency = a.currency.trim() as DepositCurrency;
  const lateRule = await feeRule(client, 'late_cancel');
  const fee = lateRule ? feeAmount(lateRule, a.price_minor, currency) : null;
  const split = lateCancelSplit(paid, fee);
  if (split.keptMinor > 0) {
    await insertFee(client, organizationId, a, 'late_cancel', split.keptMinor, null);
  }
  const refund =
    split.refundMinor > 0
      ? await queueRefunds(
          client,
          organizationId,
          a.id,
          payments,
          split.refundMinor,
          'fee_excess',
          null,
        )
      : 0;
  return { refundMinor: refund, keptMinor: split.keptMinor };
}

// ── sending a refund ─────────────────────────────────────────────────────────────────────────

type RefundRow = {
  id: string;
  appointment_id: string;
  payment_id: string;
  stripe_account_id: string;
  payment_intent_id: string;
  amount_minor: number;
  currency: string;
  reason: RefundReason;
  requested_by_user_id: string | null;
  state: 'pending' | 'done' | 'failed';
  attempts: number;
  refund_payment_id: string | null;
};

const REFUND_COLUMNS = `id, appointment_id, payment_id, stripe_account_id, payment_intent_id,
  amount_minor, currency, reason, requested_by_user_id, state, attempts, refund_payment_id`;

export type SendOutcome = 'done' | 'unchanged';

/** Stripe refused or could not be reached; the row is kept (or failed: `final`). */
export class RefundSendError extends Error {
  constructor(
    readonly refundId: string,
    readonly final: boolean,
    readonly error: unknown,
  ) {
    super('stripe refund failed');
    this.name = 'RefundSendError';
  }
}

/**
 * Sends one waiting refund to Stripe, then writes the refund of the appointment (method card, its
 * Stripe refund id, the team member who asked for it, or no one) and marks the row done. A failure:
 * the attempt counted; `failFast` („Rambursează…”: the team sees the error and decides) or the last
 * attempt → failed. `note`: the team's note of „Rambursează…”, written on the refund.
 */
export async function sendRefund(
  organizationId: string,
  refundId: string,
  options: { failFast?: boolean; note?: string | null } = {},
): Promise<{ outcome: SendOutcome; paymentId: string | null }> {
  const row = await withBookingTx(
    organizationId,
    async (client) =>
      (
        await client.query<RefundRow>(
          `SELECT ${REFUND_COLUMNS} FROM booking.stripe_refund WHERE id = $1`,
          [refundId],
        )
      ).rows[0],
    true,
  );
  if (!row || row.state !== 'pending') {
    return { outcome: 'unchanged', paymentId: row?.refund_payment_id ?? null };
  }
  let stripeRefundId: string;
  try {
    stripeRefundId = (
      await getDepositGateway().refundDeposit({
        accountId: row.stripe_account_id,
        paymentIntentId: row.payment_intent_id,
        amountMinor: row.amount_minor,
        idempotencyKey: `booking-refund-${row.id}`,
      })
    ).refundId;
  } catch (error) {
    const final = options.failFast === true || row.attempts + 1 >= REFUND_LIMITS.maxAttempts;
    await withBookingTx(organizationId, (client) =>
      client.query(
        `UPDATE booking.stripe_refund
            SET attempts = attempts + 1, updated_at = now(),
                state = CASE WHEN $2::boolean THEN 'failed' ELSE state END,
                settled_at = CASE WHEN $2::boolean THEN now() ELSE settled_at END
          WHERE id = $1 AND state = 'pending'`,
        [row.id, final],
      ),
    );
    throw new RefundSendError(row.id, final, error);
  }
  const timeZone = await getOrganizationTimeZone({ organizationId });
  return withBookingTx(organizationId, async (client, exec) => {
    const locked = (
      await client.query<RefundRow>(
        `SELECT ${REFUND_COLUMNS} FROM booking.stripe_refund WHERE id = $1 FOR UPDATE`,
        [row.id],
      )
    ).rows[0];
    if (!locked || locked.state !== 'pending') {
      return { outcome: 'unchanged' as const, paymentId: locked?.refund_payment_id ?? null };
    }
    const a = (
      await client.query<{ client_id: string }>(
        `SELECT client_id FROM booking.appointment WHERE id = $1`,
        [row.appointment_id],
      )
    ).rows[0]!;
    const paymentId = uuidv7();
    const note = options.note ?? null;
    const inserted = await client.query<{ recorded_at: Date }>(
      `INSERT INTO booking.appointment_payment
         (id, organization_id, appointment_id, client_id, kind, amount_minor, currency, method,
          note, refund_of_payment_id, recorded_by_user_id, paid_on, stripe_refund_id)
       VALUES ($1, $2, $3, $4, 'refund', $5, $6, 'card', $7, $8, $9,
               (now() AT TIME ZONE $10)::date, $11)
       RETURNING recorded_at`,
      [
        paymentId,
        organizationId,
        row.appointment_id,
        a.client_id,
        row.amount_minor,
        row.currency.trim(),
        note,
        row.payment_id,
        row.requested_by_user_id,
        timeZone,
        stripeRefundId,
      ],
    );
    await client.query(
      `UPDATE booking.stripe_refund
          SET state = 'done', stripe_refund_id = $2, refund_payment_id = $3, settled_at = now(),
              updated_at = now()
        WHERE id = $1`,
      [row.id, stripeRefundId, paymentId],
    );
    // B.22d: the e-mail „Avansul a fost rambursat” (the card read when it is sent)
    await queueDepositEmail(client, row.appointment_id, 'deposit_refunded', {
      stripeRefundId: row.id,
    });
    // the appointment's own audit code; the amount and the reason, never the note
    await appendAuditEventInTx(exec, {
      category: 'booking',
      action: AuditActions.bookingAppointmentUpdated,
      outcome: 'success',
      actorType: row.requested_by_user_id ? 'user' : 'system',
      actorId: row.requested_by_user_id,
      organizationId,
      targetType: 'booking_appointment',
      targetId: row.appointment_id,
      metadata: {
        payment: { id: paymentId, kind: 'refund', amountMinor: row.amount_minor, method: 'card' },
        stripeRefund: { reason: row.reason },
      },
    });
    await writeOutboxEvent(client, 'booking', BookingPaymentRecordedV1, {
      organizationId,
      sourceApp: 'platform',
      resourceId: paymentId,
      payload: {
        paymentId,
        appointmentId: row.appointment_id,
        clientId: a.client_id,
        kind: 'refund',
        amountMinor: row.amount_minor,
        currency: row.currency.trim() as DepositCurrency,
        method: 'card',
        recordedAt: inserted.rows[0]!.recorded_at.toISOString(),
      },
    });
    return { outcome: 'done' as const, paymentId };
  });
}

/**
 * Right after a decision is committed: the refunds of this appointment still waiting, sent now. A
 * failure changes nothing for the caller (the job sends them again).
 */
export async function sendPendingRefunds(
  organizationId: string,
  appointmentId: string,
): Promise<void> {
  const ids = await withBookingTx(
    organizationId,
    async (client) =>
      (
        await client.query<{ id: string }>(
          `SELECT id FROM booking.stripe_refund
            WHERE appointment_id = $1 AND state = 'pending' ORDER BY created_at, id`,
          [appointmentId],
        )
      ).rows,
    true,
  );
  for (const { id } of ids) {
    try {
      await sendRefund(organizationId, id);
    } catch {
      // the job booking.deposit-expiry sends it on its next run
    }
  }
}

export type RefundJobReport = {
  pending: number;
  done: number;
  failed: Array<{ organizationId: string; refundId: string; error: unknown }>;
};

/** The job's part: every business's refunds still waiting (one failing does not stop the others). */
export async function sendDueRefunds(limit = 100): Promise<RefundJobReport> {
  const due = await withBookingJobTx(
    async (client) =>
      (
        await client.query<{ organization_id: string; refund_id: string }>(
          `SELECT organization_id::text, refund_id::text FROM booking.stripe_refunds_due($1)`,
          [limit],
        )
      ).rows,
  );
  const report: RefundJobReport = { pending: due.length, done: 0, failed: [] };
  for (const r of due) {
    try {
      const { outcome } = await sendRefund(r.organization_id, r.refund_id);
      if (outcome === 'done') report.done += 1;
    } catch (error) {
      report.failed.push({ organizationId: r.organization_id, refundId: r.refund_id, error });
    }
  }
  return report;
}
