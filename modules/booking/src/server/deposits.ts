import type { PoolClient } from 'pg';
import type { TenantContext } from '@ventora/access';
import { AuditActions, appendAuditEventInTx, type AuditSqlExecutor } from '@ventora/audit';
import { getDepositGateway, type DepositCheckoutState, type DepositEvent } from '@ventora/billing';
import { getCatalogForOrg } from '@ventora/commercial';
import { BookingAppointmentCancelledV1, BookingPaymentRecordedV1 } from '@ventora/contracts';
import { guardBulkOp, uuidv7, writeOutboxEvent } from '@ventora/db-kit';
import { Conflict, InvalidInput } from '@ventora/errors';
import { platformLink } from '@ventora/notifications';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { hubOnly, makePublicContext } from './actor';
import { audit, history, tx } from './appointments';
import { queueDepositEmail } from './client-emails';
import { withBookingJobTx, withBookingTx } from './db';
import { DEPOSIT_LIMITS, type DepositCurrency, type DepositRule } from './deposit-amount';
import { sendDueRefunds } from './refunds';
import { activeStripeAccount } from './stripe-connect';
import { isUuid } from './validation';

/*
 * Lot B.22b — the deposit at the online booking (BOOKING.md B.22, D-B-7, D-PN-6, D-B-6; design
 * BookingPayments + BookingDeposit, S116 b/d). On the salon's own Stripe account (B.22a, direct
 * charges); no Ventora Systems fee in the pilot (S116-D14); the card is never kept (S116-D6).
 *
 *   Setări · „Plăți și avans”   on / off (only with an active Stripe account), fixed amount in the
 *                               business's currency or 10–50%, all services or the chosen ones,
 *                               „Risc ridicat” at any service, the refund rule (B.22c applies it)
 *   the public page             the code first; the right code makes the appointment „Așteaptă
 *                               plata” (appointments.ts, depositAmount), then a Checkout Session on
 *                               the salon's account (ui_mode elements: the Payment Element in the
 *                               page, S116-D4); the time held 15 minutes (S116-D5)
 *   the webhook                 checkout.session.completed / async_payment_succeeded (paid) →
 *                               „Confirmată” + the payment of the appointment (B.21), once;
 *                               expired / async_payment_failed → cancelled, the time released
 *   the job booking.deposit-expiry  the open checkouts past their time: expired at Stripe, then
 *                               cancelled here (or confirmed, if the money came in meanwhile); a
 *                               payment that lands after the time ran out is refunded in full
 *
 * Decisions of the founder (02.12.2026): paid → „Confirmată” always (also with manual confirmation
 * and for „Risc ridicat”: the deposit replaces the confirmation, D-B-6).
 *
 * The webhook and the job have no session: the business comes from the checkout (a SECURITY DEFINER
 * lookup of the ids only), then everything runs in its own context, under RLS. The history and the
 * audit record the client as the actor (the client paid or did not pay), like the public page.
 */

// ── the settings ─────────────────────────────────────────────────────────────────────────────

export type DepositKind = 'fixed' | 'percent';
export type DepositScope = 'all' | 'chosen';
/** In full within the free cancellation (Setări › Reguli) or in full any time before (B.22c). */
export type DepositRefund = 'window' | 'before';

export type DepositSettings = {
  enabled: boolean;
  kind: DepositKind;
  /** The fixed amount, in minor units of the business's currency, or null. */
  amountMinor: number | null;
  percent: number | null;
  scope: DepositScope;
  /** „Cere avans clienților cu „Risc ridicat” la orice serviciu”. */
  highRisk: boolean;
  refund: DepositRefund;
  /** „Doar serviciile alese”: the services that ask the deposit. */
  serviceIds: string[];
  /** The business's currency: the one of the fixed amount. */
  currency: DepositCurrency;
  /** The salon's Stripe account is active: the deposit can be turned on. */
  stripeActive: boolean;
  updatedAt: Date | null;
};

type SettingsRow = {
  enabled: boolean;
  kind: DepositKind;
  amount_minor: number | null;
  percent: number | null;
  scope: DepositScope;
  high_risk: boolean;
  refund: DepositRefund;
  updated_at: Date;
};

const DEFAULTS: SettingsRow = {
  enabled: false,
  kind: 'fixed',
  amount_minor: null,
  percent: null,
  scope: 'all',
  high_risk: true,
  refund: 'window',
  updated_at: new Date(0),
};

async function readSettingsRow(client: PoolClient): Promise<SettingsRow | null> {
  const { rows } = await client.query<SettingsRow>(
    `SELECT enabled, kind, amount_minor, percent, scope, high_risk, refund, updated_at
       FROM booking.deposit_settings`,
  );
  return rows[0] ?? null;
}

async function businessCurrency(organizationId: string): Promise<DepositCurrency> {
  const catalog = await getCatalogForOrg(organizationId);
  return catalog.currency === 'EUR' ? 'EUR' : 'RON';
}

async function readAll(client: PoolClient): Promise<Omit<DepositSettings, 'currency'>> {
  const row = await readSettingsRow(client);
  const r = row ?? DEFAULTS;
  const services = await client.query<{ id: string }>(
    `SELECT id FROM booking.service WHERE deposit_required ORDER BY sort_order, id`,
  );
  return {
    enabled: r.enabled,
    kind: r.kind,
    amountMinor: r.amount_minor,
    percent: r.percent,
    scope: r.scope,
    highRisk: r.high_risk,
    refund: r.refund,
    serviceIds: services.rows.map((s) => s.id),
    stripeActive: (await activeStripeAccount(client)) !== null,
    updatedAt: row ? row.updated_at : null,
  };
}

/** Setări · „Plăți și avans”: the deposit as it is set. */
export async function getDepositSettingsInOrg(ctx: TenantContext): Promise<DepositSettings> {
  hubOnly(ctx);
  const [settings, currency] = await Promise.all([
    tx(ctx, (client) => readAll(client), true),
    businessCurrency(ctx.organizationId),
  ]);
  return { ...settings, currency };
}

function bool(field: string, value: unknown): boolean {
  if (typeof value !== 'boolean') throw new InvalidInput(field, 'invalid');
  return value;
}

function oneOf<T extends string>(field: string, value: unknown, values: readonly T[]): T {
  if (!(values as readonly unknown[]).includes(value)) throw new InvalidInput(field, 'invalid');
  return value as T;
}

function intOrNull(field: string, value: unknown, min: number, max: number): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new InvalidInput(field, 'invalid');
  }
  return value;
}

/**
 * Saves the deposit; a field left out keeps its value. Turning it on needs the salon's Stripe
 * account active (Conflict('stripe_not_active')); on, the fixed amount or the percentage is
 * required. `serviceIds` replaces the chosen services (used with scope 'chosen').
 */
export async function setDepositSettingsInOrg(
  ctx: TenantContext,
  input: {
    enabled?: unknown;
    kind?: unknown;
    amountMinor?: unknown;
    percent?: unknown;
    scope?: unknown;
    highRisk?: unknown;
    refund?: unknown;
    serviceIds?: unknown;
  },
): Promise<DepositSettings> {
  hubOnly(ctx);
  let serviceIds: string[] | null = null;
  if (input.serviceIds !== undefined) {
    if (!Array.isArray(input.serviceIds) || input.serviceIds.length > 500) {
      throw new InvalidInput('serviceIds', 'invalid');
    }
    if (!input.serviceIds.every((id) => isUuid(id)))
      throw new InvalidInput('serviceIds', 'invalid');
    serviceIds = [...new Set(input.serviceIds as string[])];
  }
  await tx(ctx, async (client, exec) => {
    const current = (await readSettingsRow(client)) ?? DEFAULTS;
    const next: SettingsRow = {
      enabled: input.enabled === undefined ? current.enabled : bool('enabled', input.enabled),
      kind:
        input.kind === undefined ? current.kind : oneOf('kind', input.kind, ['fixed', 'percent']),
      amount_minor:
        input.amountMinor === undefined
          ? current.amount_minor
          : intOrNull(
              'amountMinor',
              input.amountMinor,
              DEPOSIT_LIMITS.amountMinor.min,
              DEPOSIT_LIMITS.amountMinor.max,
            ),
      percent:
        input.percent === undefined
          ? current.percent
          : intOrNull(
              'percent',
              input.percent,
              DEPOSIT_LIMITS.percent.min,
              DEPOSIT_LIMITS.percent.max,
            ),
      scope:
        input.scope === undefined ? current.scope : oneOf('scope', input.scope, ['all', 'chosen']),
      high_risk:
        input.highRisk === undefined ? current.high_risk : bool('highRisk', input.highRisk),
      refund:
        input.refund === undefined
          ? current.refund
          : oneOf('refund', input.refund, ['window', 'before']),
      updated_at: current.updated_at,
    };
    if (next.enabled && next.kind === 'fixed' && next.amount_minor === null) {
      throw new InvalidInput('amountMinor', 'required');
    }
    if (next.enabled && next.kind === 'percent' && next.percent === null) {
      throw new InvalidInput('percent', 'required');
    }
    // „Pornește Stripe întâi”: no deposit without an active account (turning it on)
    if (next.enabled && !current.enabled && !(await activeStripeAccount(client))) {
      throw new Conflict('stripe_not_active');
    }
    await client.query(
      `INSERT INTO booking.deposit_settings
         (organization_id, enabled, kind, amount_minor, percent, scope, high_risk, refund,
          updated_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (organization_id) DO UPDATE
         SET enabled = EXCLUDED.enabled, kind = EXCLUDED.kind,
             amount_minor = EXCLUDED.amount_minor, percent = EXCLUDED.percent,
             scope = EXCLUDED.scope, high_risk = EXCLUDED.high_risk, refund = EXCLUDED.refund,
             updated_by_user_id = EXCLUDED.updated_by_user_id, updated_at = now()`,
      [
        ctx.organizationId,
        next.enabled,
        next.kind,
        next.amount_minor,
        next.percent,
        next.scope,
        next.high_risk,
        next.refund,
        ctx.userId,
      ],
    );
    if (serviceIds) {
      // an id of another business matches nothing (RLS)
      guardBulkOp('booking.service.deposit_required', { chosen: serviceIds.length });
      await client.query(
        `UPDATE booking.service SET deposit_required = (id = ANY($1::uuid[]))
          WHERE deposit_required IS DISTINCT FROM (id = ANY($1::uuid[]))`,
        [serviceIds],
      );
    }
    await audit(
      exec,
      ctx,
      AuditActions.bookingSettingsUpdated,
      'booking_settings',
      ctx.organizationId,
      {
        deposit: {
          enabled: next.enabled,
          kind: next.kind,
          amountMinor: next.amount_minor,
          percent: next.percent,
          scope: next.scope,
          highRisk: next.high_risk,
          refund: next.refund,
          ...(serviceIds ? { services: serviceIds.length } : {}),
        },
      },
    );
  });
  return getDepositSettingsInOrg(ctx);
}

/**
 * The public page, at the right code: the deposit rule for this service and client, or null (off,
 * no active Stripe account, a service not chosen and a client without „Risc ridicat”). The amount
 * itself comes from the price the member applies (appointments.ts, depositAmount).
 */
export async function depositRuleFor(
  organizationId: string,
  serviceId: string,
  highRisk: boolean,
): Promise<{ rule: DepositRule; accountId: string } | null> {
  const found = await withBookingTx(
    organizationId,
    async (client) => {
      const settings = await readSettingsRow(client);
      if (!settings?.enabled) return null;
      const accountId = await activeStripeAccount(client);
      if (!accountId) return null;
      const service = (
        await client.query<{ deposit_required: boolean }>(
          `SELECT deposit_required FROM booking.service WHERE id = $1`,
          [serviceId],
        )
      ).rows[0];
      const applies =
        settings.scope === 'all' ||
        service?.deposit_required === true ||
        (highRisk && settings.high_risk);
      return applies ? { settings, accountId } : null;
    },
    true,
  );
  if (!found) return null;
  const { settings, accountId } = found;
  if (settings.kind === 'percent' && settings.percent !== null) {
    return { rule: { kind: 'percent', percent: settings.percent }, accountId };
  }
  if (settings.kind === 'fixed' && settings.amount_minor !== null) {
    return {
      rule: {
        kind: 'fixed',
        amountMinor: settings.amount_minor,
        currency: await businessCurrency(organizationId),
      },
      accountId,
    };
  }
  return null;
}

// ── the checkout ─────────────────────────────────────────────────────────────────────────────

/** What the page needs for the Payment Element (Stripe.js on the salon's account). */
export type DepositPayment = {
  clientSecret: string;
  stripeAccountId: string;
  amountMinor: number;
  currency: DepositCurrency;
  /** The time is held until then (15 minutes after the code). */
  dueAt: Date;
};

type AppointmentForDeposit = {
  id: string;
  service_name: string;
  deposit_minor: number | null;
  deposit_currency: string | null;
  payment_due_at: Date | null;
};

/**
 * Right after the appointment is made „Așteaptă plata”: the Checkout Session on the salon's account
 * (idempotent per appointment) and its row. Stripe failing → the appointment is cancelled at once
 * (the time released) and Conflict('payment_unavailable').
 */
export async function startDepositCheckout(
  ctx: TenantContext,
  input: {
    appointmentId: string;
    accountId: string;
    slug: string;
    manageToken: string;
    email: string | null;
  },
): Promise<DepositPayment> {
  const a = await withBookingTx(
    ctx.organizationId,
    async (client) =>
      (
        await client.query<AppointmentForDeposit>(
          `SELECT id, service_name, deposit_minor, deposit_currency, payment_due_at
             FROM booking.appointment WHERE id = $1 AND status = 'awaiting_payment'`,
          [input.appointmentId],
        )
      ).rows[0],
    true,
  );
  if (!a || a.deposit_minor === null || !a.deposit_currency || !a.payment_due_at) {
    throw new Conflict('payment_unavailable');
  }
  const currency = a.deposit_currency.trim() as DepositCurrency;
  let session: { sessionId: string; clientSecret: string };
  try {
    session = await getDepositGateway().createDepositCheckout({
      accountId: input.accountId,
      amountMinor: a.deposit_minor,
      currency,
      description: `Avans · ${a.service_name}`,
      customerEmail: input.email,
      // back to the client's page of the booking (B.11b), which shows its state
      returnUrl: platformLink(`/r/${encodeURIComponent(input.slug)}/m/${input.manageToken}`),
      metadata: {
        ventora_organization_id: ctx.organizationId,
        booking_appointment_id: a.id,
      },
      idempotencyKey: `booking-deposit-${a.id}`,
    });
  } catch {
    await withBookingTx(ctx.organizationId, (client, exec) =>
      expireAppointment(client, exec, ctx.organizationId, a.id),
    );
    throw new Conflict('payment_unavailable');
  }
  await withBookingTx(ctx.organizationId, (client) =>
    client.query(
      `INSERT INTO booking.deposit_checkout
         (organization_id, appointment_id, stripe_account_id, checkout_session_id, amount_minor,
          currency, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (appointment_id) DO NOTHING`,
      [
        ctx.organizationId,
        a.id,
        input.accountId,
        session.sessionId,
        a.deposit_minor,
        currency,
        a.payment_due_at,
      ],
    ),
  );
  return {
    clientSecret: session.clientSecret,
    stripeAccountId: input.accountId,
    amountMinor: a.deposit_minor,
    currency,
    dueAt: a.payment_due_at,
  };
}

/**
 * „Programarea așteaptă plata avansului”: the client came back (their link, B.11b) — the Payment
 * Element again while the time is still held; null when nothing is left to pay.
 */
export async function resumeDepositInOrg(
  organizationId: string,
  appointmentId: string,
): Promise<DepositPayment | null> {
  const row = await withBookingTx(
    organizationId,
    async (client) =>
      (
        await client.query<CheckoutRow>(
          `SELECT ${CHECKOUT_COLUMNS} FROM booking.deposit_checkout
            WHERE appointment_id = $1 AND state = 'open' AND due_at > now()`,
          [appointmentId],
        )
      ).rows[0],
    true,
  );
  if (!row) return null;
  const state = await getDepositGateway().retrieveDepositCheckout(
    row.stripe_account_id,
    row.checkout_session_id,
  );
  if (state.paid) {
    await settleCheckout(organizationId, { id: row.id }, state);
    return null;
  }
  if (state.status !== 'open' || !state.clientSecret) return null;
  return {
    clientSecret: state.clientSecret,
    stripeAccountId: row.stripe_account_id,
    amountMinor: row.amount_minor,
    currency: row.currency.trim() as DepositCurrency,
    dueAt: row.due_at,
  };
}

// ── settling a checkout (the webhook, the job, the client's return) ─────────────────────────

type CheckoutRow = {
  id: string;
  appointment_id: string;
  stripe_account_id: string;
  checkout_session_id: string;
  amount_minor: number;
  currency: string;
  state: 'open' | 'paid' | 'expired' | 'refund_due' | 'refunded';
  payment_intent_id: string | null;
  due_at: Date;
};

const CHECKOUT_COLUMNS = `id, appointment_id, stripe_account_id, checkout_session_id, amount_minor,
  currency, state, payment_intent_id, due_at`;

/** The client is the actor of the payment (or of not paying), like on the public page. */
const NO_USER = '00000000-0000-0000-0000-000000000000';
const clientContext = (organizationId: string) => makePublicContext(organizationId, NO_USER);

/**
 * „Așteaptă plata” not paid in time: cancelled by the client, never late (it was never confirmed),
 * the time released; the event booking.appointment.cancelled gives the quota back.
 */
async function expireAppointment(
  client: PoolClient,
  exec: AuditSqlExecutor,
  organizationId: string,
  appointmentId: string,
): Promise<boolean> {
  const ctx = clientContext(organizationId);
  const { rows } = await client.query<{
    staff_member_id: string;
    client_id: string;
    starts_at: Date;
    cancelled_at: Date;
    cancel_minutes_before: number;
  }>(
    `UPDATE booking.appointment
        SET status = 'cancelled', cancelled_at = now(), cancelled_by = 'client',
            cancelled_by_user_id = NULL,
            cancel_minutes_before = floor(extract(epoch FROM (starts_at - now())) / 60)::int,
            cancel_late = false
      WHERE id = $1 AND status = 'awaiting_payment'
      RETURNING staff_member_id, client_id, starts_at, cancelled_at, cancel_minutes_before`,
    [appointmentId],
  );
  const a = rows[0];
  if (!a) return false;
  await history(client, ctx, appointmentId, {
    kind: 'status',
    from: 'awaiting_payment',
    to: 'cancelled',
  });
  await writeOutboxEvent(client, 'booking', BookingAppointmentCancelledV1, {
    organizationId,
    sourceApp: 'platform',
    resourceId: appointmentId,
    payload: {
      appointmentId,
      staffMemberId: a.staff_member_id,
      clientId: a.client_id,
      startsAt: a.starts_at.toISOString(),
      cancelledAt: a.cancelled_at.toISOString(),
      by: 'client',
      late: false,
      minutesBefore: a.cancel_minutes_before,
      quotaRefund: a.cancelled_at.getTime() < a.starts_at.getTime(),
    },
  });
  await audit(
    exec,
    ctx,
    AuditActions.bookingAppointmentCancelled,
    'booking_appointment',
    appointmentId,
    {
      from: 'awaiting_payment',
      by: 'client',
      reason: 'deposit_not_paid',
      late: false,
    },
  );
  // B.22d: the e-mail „Timpul pentru plată a expirat” (the time released)
  await queueDepositEmail(client, appointmentId, 'deposit_expired');
  return true;
}

/** Paid: „Confirmată” and the deposit as a payment of the appointment (method card, by Stripe). */
async function confirmPaid(
  client: PoolClient,
  exec: AuditSqlExecutor,
  organizationId: string,
  row: CheckoutRow,
  paymentIntentId: string,
  timeZone: string,
): Promise<boolean> {
  const ctx = clientContext(organizationId);
  const { rows } = await client.query<{ client_id: string; currency: string }>(
    `UPDATE booking.appointment SET status = 'confirmed'
      WHERE id = $1 AND status = 'awaiting_payment'
      RETURNING client_id, currency`,
    [row.appointment_id],
  );
  const a = rows[0];
  if (!a) return false;
  await history(client, ctx, row.appointment_id, {
    kind: 'status',
    from: 'awaiting_payment',
    to: 'confirmed',
  });
  const paymentId = uuidv7();
  const inserted = await client.query<{ recorded_at: Date }>(
    `INSERT INTO booking.appointment_payment
       (id, organization_id, appointment_id, client_id, kind, amount_minor, currency, method,
        note, refund_of_payment_id, recorded_by_user_id, paid_on, stripe_payment_intent_id)
     VALUES ($1, $2, $3, $4, 'payment', $5, $6, 'card', NULL, NULL, NULL,
             (now() AT TIME ZONE $7)::date, $8)
     RETURNING recorded_at`,
    [
      paymentId,
      organizationId,
      row.appointment_id,
      a.client_id,
      row.amount_minor,
      row.currency.trim(),
      timeZone,
      paymentIntentId,
    ],
  );
  await appendAuditEventInTx(exec, {
    category: 'booking',
    action: AuditActions.bookingAppointmentStatusChanged,
    outcome: 'success',
    actorType: 'anonymous',
    actorId: null,
    organizationId,
    targetType: 'booking_appointment',
    targetId: row.appointment_id,
    metadata: {
      from: 'awaiting_payment',
      to: 'confirmed',
      payment: { id: paymentId, kind: 'payment', amountMinor: row.amount_minor, method: 'card' },
      deposit: true,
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
      kind: 'payment',
      amountMinor: row.amount_minor,
      currency: row.currency.trim() as DepositCurrency,
      method: 'card',
      recordedAt: inserted.rows[0]!.recorded_at.toISOString(),
    },
  });
  // B.22d: the e-mail „Am primit avansul” (in place of the confirmation)
  await queueDepositEmail(client, row.appointment_id, 'deposit_paid');
  return true;
}

export type SettleOutcome = 'paid' | 'expired' | 'refund_due' | 'unchanged';

/**
 * One checkout moved by what Stripe says, in the business's context, the row locked: paid → the
 * appointment confirmed (or, if it was cancelled meanwhile, the payment marked for a full refund);
 * expired / failed → the appointment cancelled. The same state twice changes nothing.
 */
export async function settleCheckout(
  organizationId: string,
  where: { id: string } | { sessionId: string },
  state: Pick<DepositCheckoutState, 'status' | 'paid' | 'paymentIntentId'>,
  expectedAccountId?: string | null,
): Promise<SettleOutcome> {
  const timeZone = state.paid ? await getOrganizationTimeZone({ organizationId }) : 'UTC';
  return withBookingTx(organizationId, async (client, exec) => {
    const row = (
      await client.query<CheckoutRow>(
        'id' in where
          ? `SELECT ${CHECKOUT_COLUMNS} FROM booking.deposit_checkout WHERE id = $1 FOR UPDATE`
          : `SELECT ${CHECKOUT_COLUMNS} FROM booking.deposit_checkout
              WHERE checkout_session_id = $1 FOR UPDATE`,
        ['id' in where ? where.id : where.sessionId],
      )
    ).rows[0];
    if (!row) return 'unchanged';
    // an event of another account about this session id: ignored
    if (expectedAccountId !== undefined && expectedAccountId !== row.stripe_account_id) {
      return 'unchanged';
    }
    if (state.paid) {
      if (row.state !== 'open' && row.state !== 'expired') return 'unchanged';
      if (!state.paymentIntentId) return 'unchanged';
      if (
        row.state === 'open' &&
        (await confirmPaid(client, exec, organizationId, row, state.paymentIntentId, timeZone))
      ) {
        await client.query(
          `UPDATE booking.deposit_checkout
              SET state = 'paid', payment_intent_id = $2, settled_at = now(), updated_at = now()
            WHERE id = $1`,
          [row.id, state.paymentIntentId],
        );
        return 'paid';
      }
      // the time ran out (or the appointment was cancelled) before the money came: never kept
      await client.query(
        `UPDATE booking.deposit_checkout
            SET state = 'refund_due', payment_intent_id = $2, settled_at = NULL, updated_at = now()
          WHERE id = $1`,
        [row.id, state.paymentIntentId],
      );
      return 'refund_due';
    }
    if (state.status === 'open' || row.state !== 'open') return 'unchanged';
    await expireAppointment(client, exec, organizationId, row.appointment_id);
    await client.query(
      `UPDATE booking.deposit_checkout SET state = 'expired', settled_at = now(), updated_at = now()
        WHERE id = $1`,
      [row.id],
    );
    return 'expired';
  });
}

// ── the webhook ──────────────────────────────────────────────────────────────────────────────

const PAID_EVENTS = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
]);
const ENDED_EVENTS = new Set(['checkout.session.expired', 'checkout.session.async_payment_failed']);

/**
 * The Connect payment webhook (no session): the business of the session, then the checkout settled
 * in its context. Another event, an unknown session or another account → 'unchanged'. The same
 * event twice → one confirmation (the row's state).
 */
export async function handleDepositEvent(event: DepositEvent): Promise<SettleOutcome> {
  if (!event.sessionId) return 'unchanged';
  const paid = PAID_EVENTS.has(event.type) && event.paid;
  const ended = ENDED_EVENTS.has(event.type);
  if (!paid && !ended) return 'unchanged';
  const organizationId = await withBookingJobTx(async (client) => {
    const { rows } = await client.query<{ organization_id: string | null }>(
      `SELECT booking.organization_of_deposit_checkout($1) AS organization_id`,
      [event.sessionId],
    );
    return rows[0]?.organization_id ?? null;
  });
  if (!organizationId) return 'unchanged';
  return settleCheckout(
    organizationId,
    { sessionId: event.sessionId },
    paid
      ? { status: 'complete', paid: true, paymentIntentId: event.paymentIntentId }
      : { status: 'expired', paid: false, paymentIntentId: null },
    event.accountId,
  );
}

// ── the expiry (the job, and each public request of the business) ───────────────────────────

/** One checkout due: expired at Stripe, then settled here; a refund due sent to Stripe. */
async function settleDue(
  organizationId: string,
  checkoutId: string,
): Promise<SettleOutcome | 'refunded'> {
  const row = await withBookingTx(
    organizationId,
    async (client) =>
      (
        await client.query<CheckoutRow>(
          `SELECT ${CHECKOUT_COLUMNS} FROM booking.deposit_checkout WHERE id = $1`,
          [checkoutId],
        )
      ).rows[0],
    true,
  );
  if (!row) return 'unchanged';
  const gateway = getDepositGateway();
  if (row.state === 'refund_due' && row.payment_intent_id) {
    await gateway.refundDeposit({
      accountId: row.stripe_account_id,
      paymentIntentId: row.payment_intent_id,
      idempotencyKey: `booking-deposit-refund-${row.id}`,
    });
    await withBookingTx(organizationId, async (client) => {
      const done = await client.query(
        `UPDATE booking.deposit_checkout SET state = 'refunded', settled_at = now(), updated_at = now()
          WHERE id = $1 AND state = 'refund_due'`,
        [row.id],
      );
      // B.22d: the e-mail „Avansul a fost rambursat”, once
      if (done.rowCount) {
        await queueDepositEmail(client, row.appointment_id, 'deposit_refunded', {
          checkoutId: row.id,
        });
      }
    });
    return 'refunded';
  }
  if (row.state !== 'open' || row.due_at.getTime() > Date.now()) return 'unchanged';
  const state = await gateway.expireDepositCheckout(row.stripe_account_id, row.checkout_session_id);
  return settleCheckout(organizationId, { id: row.id }, state);
}

export type DepositExpiryReport = {
  checkouts: number;
  expired: number;
  paid: number;
  refunded: number;
  /** B.22c: the refunds to the card still waiting (a cancellation, a fee, „Rambursează…”). */
  stripeRefunds: number;
  stripeRefundsDone: number;
  failed: Array<{ organizationId: string; checkoutId: string; error: unknown }>;
};

function count(report: DepositExpiryReport, outcome: SettleOutcome | 'refunded'): void {
  if (outcome === 'expired') report.expired += 1;
  if (outcome === 'paid') report.paid += 1;
  if (outcome === 'refunded') report.refunded += 1;
}

/**
 * The job booking.deposit-expiry: every business's checkouts past their time and refunds due, and
 * (B.22c) the refunds to the card still waiting; one that fails does not stop the others (the
 * platform throws them together, Sentry, retry).
 */
export async function runDepositExpiryJob(): Promise<DepositExpiryReport> {
  const due = await withBookingJobTx(
    async (client) =>
      (
        await client.query<{
          organization_id: string;
          checkout_id: string | null;
          appointment_id: string;
        }>(
          `SELECT organization_id::text, checkout_id::text, appointment_id::text
             FROM booking.deposit_checkouts_due($1)`,
          [100],
        )
      ).rows,
  );
  const report: DepositExpiryReport = {
    checkouts: due.length,
    expired: 0,
    paid: 0,
    refunded: 0,
    stripeRefunds: 0,
    stripeRefundsDone: 0,
    failed: [],
  };
  for (const row of due) {
    const organizationId = row.organization_id;
    const checkoutId = row.checkout_id ?? row.appointment_id;
    try {
      if (row.checkout_id) {
        count(report, await settleDue(organizationId, row.checkout_id));
      } else {
        // „Așteaptă plata” without a checkout (never written): nothing to pay, the time released
        const expired = await withBookingTx(organizationId, (client, exec) =>
          expireAppointment(client, exec, organizationId, row.appointment_id),
        );
        if (expired) report.expired += 1;
      }
    } catch (error) {
      report.failed.push({ organizationId, checkoutId, error });
    }
  }
  // B.22c: the refunds to the card still waiting (the id of the refund in place of the checkout)
  const refunds = await sendDueRefunds();
  report.stripeRefunds = refunds.pending;
  report.stripeRefundsDone = refunds.done;
  for (const f of refunds.failed) {
    report.failed.push({
      organizationId: f.organizationId,
      checkoutId: f.refundId,
      error: f.error,
    });
  }
  return report;
}

/**
 * Before the free times of the public page are read: this business's checkouts past their time,
 * so a time not paid for is free again without waiting for the job. Stripe failing here changes
 * nothing for the page (the job tries again).
 */
export async function expireDueDepositsInOrg(organizationId: string): Promise<void> {
  const due = await withBookingTx(
    organizationId,
    async (client) =>
      (
        await client.query<{ id: string }>(
          `SELECT id FROM booking.deposit_checkout WHERE state = 'open' AND due_at <= now() LIMIT 20`,
        )
      ).rows,
    true,
  );
  for (const { id } of due) {
    try {
      await settleDue(organizationId, id);
    } catch {
      // the job booking.deposit-expiry settles it on its next run
    }
  }
}
