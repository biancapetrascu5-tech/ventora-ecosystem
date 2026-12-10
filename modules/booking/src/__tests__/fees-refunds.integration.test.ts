import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { configureAccess } from '@ventora/access';
import { closeAuditPools } from '@ventora/audit';
import {
  setDepositGatewayForTests,
  type DepositCheckoutState,
  type DepositGateway,
} from '@ventora/billing';
import { Conflict, InvalidInput } from '@ventora/errors';
import {
  CaptureEmailAdapter,
  emailMessages,
  fill,
  formatMoney,
  setEmailChannel,
} from '@ventora/notifications';
import {
  cancelAppointment,
  chargeAppointmentFee,
  configurePublicBooking,
  createService,
  getAppointmentPayments,
  getFeeSettings,
  handleDepositEvent,
  listStaff,
  markNoShow,
  recordPayment,
  recordRefund,
  runClientEmailJob,
  runDepositExpiryJob,
  setBusinessHours,
  setDepositSettings,
  setFeeSettings,
  startPublicBooking,
  verifyPublicBooking,
} from '../contract/index.js';
import { closeBookingPool } from '../server/db.js';

/*
 * Lot B.22c on a real Postgres, with a fake Stripe (CI has no keys): the refunds of the deposit and
 * the late-cancellation / no-show fees (decisions of the founder, 02.12.2026). The salon cancels →
 * the deposit back in full; the client cancels in time → in full; late → kept up to the fee, the
 * rest back; „Nu a venit” → the fee (the rest a balance) or no fee (the deposit back); „Rambursează…”
 * on the deposit → to the card through Stripe; Stripe down → retried by the job, never twice; T1.
 */

const mailbox = new CaptureEmailAdapter();
setEmailChannel(mailbox);

const adminPool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 2,
});
const adminQuery = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await adminPool.query(sql, params)).rows as T[];
const uuid = () => crypto.randomUUID();
const orgs: string[] = [];

/** A fake Stripe for the deposits: sessions in memory, their state set by the test. */
class FakeDeposit implements DepositGateway {
  sessions = new Map<string, DepositCheckoutState & { accountId: string; amountMinor: number }>();
  created: Array<{ accountId: string; amountMinor: number; currency: string; key: string }> = [];
  refunds: Array<{
    accountId: string;
    paymentIntentId: string;
    amountMinor: number | null;
    key: string;
    refundId: string;
  }> = [];
  failNext = false;
  async createDepositCheckout(input: {
    accountId: string;
    amountMinor: number;
    currency: 'RON' | 'EUR';
    idempotencyKey: string;
  }) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('stripe down');
    }
    const sessionId = `cs_test_${input.idempotencyKey.replace(/[^a-z0-9]/gi, '').slice(-24)}`;
    this.created.push({
      accountId: input.accountId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      key: input.idempotencyKey,
    });
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, {
        sessionId,
        status: 'open',
        paid: false,
        paymentIntentId: null,
        clientSecret: `${sessionId}_secret`,
        accountId: input.accountId,
        amountMinor: input.amountMinor,
      });
    }
    return { sessionId, clientSecret: `${sessionId}_secret` };
  }
  async retrieveDepositCheckout(_accountId: string, sessionId: string) {
    return this.sessions.get(sessionId)!;
  }
  async expireDepositCheckout(_accountId: string, sessionId: string) {
    const s = this.sessions.get(sessionId)!;
    if (s.status === 'open')
      this.sessions.set(sessionId, { ...s, status: 'expired', clientSecret: null });
    return this.sessions.get(sessionId)!;
  }
  /** B.22c: the next refunds fail (Stripe down). */
  failRefunds = false;
  async refundDeposit(input: {
    accountId: string;
    paymentIntentId: string;
    amountMinor?: number;
    idempotencyKey: string;
  }) {
    if (this.failRefunds) throw new Error('stripe down');
    // the same key → the same refund (Stripe's idempotency)
    const known = this.refunds.find((r) => r.key === input.idempotencyKey);
    if (known) return { refundId: known.refundId };
    const refundId = `re_test${this.refunds.length + 1}`;
    this.refunds.push({
      accountId: input.accountId,
      paymentIntentId: input.paymentIntentId,
      amountMinor: input.amountMinor ?? null,
      key: input.idempotencyKey,
      refundId,
    });
    return { refundId };
  }
  /** B.22d: the card and the receipt of the e-mails; null to test an e-mail without them. */
  card: { brand: string; last4: string } | null = { brand: 'Visa', last4: '4242' };
  receiptUrl: string | null = 'https://pay.stripe.com/receipts/test';
  failCard = false;
  async depositPayment() {
    if (this.failCard) throw new Error('stripe down');
    return { card: this.card, receiptUrl: this.receiptUrl };
  }
  parseDepositEvent(): never {
    throw new Error('not used');
  }
  /** The client paid in the Payment Element. */
  pay(sessionId: string) {
    const s = this.sessions.get(sessionId)!;
    const paymentIntentId = `pi_${sessionId.slice(-12)}`;
    this.sessions.set(sessionId, {
      ...s,
      status: 'complete',
      paid: true,
      paymentIntentId,
      clientSecret: null,
    });
    return paymentIntentId;
  }
}

const stripe = new FakeDeposit();

type Person = { userId: string; token: string };

async function person(organizationId: string, role: 'owner' | 'admin'): Promise<Person> {
  const userId = uuid();
  await adminQuery(
    `INSERT INTO identity.users (id, name, email, email_verified, two_factor_enabled, created_at, updated_at)
     VALUES ($1, $2, $3, true, true, NOW(), NOW())`,
    [userId, role, `b22c-${userId}@test.local`],
  );
  await adminQuery(
    `INSERT INTO organizations.membership (id, organization_id, user_id, role, status, updated_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'active', NOW())`,
    [uuid(), organizationId, userId, role],
  );
  await adminQuery(
    `INSERT INTO access.application_access (organization_id, user_id, application_id)
     VALUES ($1::uuid, $2::uuid, 'booking') ON CONFLICT DO NOTHING`,
    [organizationId, userId],
  );
  const token = uuid();
  await adminQuery(
    `INSERT INTO identity.sessions (id, user_id, token, expires_at, created_at, updated_at, active_organization_id)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour', NOW(), NOW(), $4::uuid)`,
    [uuid(), userId, token, organizationId],
  );
  return { userId, token };
}

const founder = uuid();

/** A published plan with booking (1000 appointments) and a subscription in RON. */
async function subscribe(organizationId: string) {
  const [{ id: planId }] = await adminQuery<{ id: string }>(
    `INSERT INTO commercial.plan (code, name, created_by_founder_id) VALUES ($1, 'B22c', $2) RETURNING id`,
    [`b22c-${uuid().slice(0, 8)}`, founder],
  );
  const [{ id }] = await adminQuery<{ id: string }>(
    `INSERT INTO commercial.plan_version (plan_id, version_number, created_by_founder_id)
     VALUES ($1, 1, $2) RETURNING id`,
    [planId, founder],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_application (plan_version_id, application_id) VALUES ($1, 'booking')`,
    [id],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_quota (plan_version_id, quota_key, limit_value)
     VALUES ($1, 'booking.appointments', 1000)`,
    [id],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_price (plan_version_id, currency, kind, amount_minor)
     VALUES ($1, 'RON', 'month', 100)`,
    [id],
  );
  await adminQuery(
    `UPDATE commercial.plan_version SET published_at = now(), published_by_founder_id = $2 WHERE id = $1`,
    [id, founder],
  );
  await adminQuery(
    `INSERT INTO commercial.subscription
       (organization_id, plan_version_id, interval, currency, started_on, anchor_day, status, created_by_founder_id)
     VALUES ($1, $2, 'month', 'RON', CURRENT_DATE, EXTRACT(DAY FROM CURRENT_DATE), 'active', $3)`,
    [organizationId, id, founder],
  );
}

const WEEK_OPEN = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
  weekday,
  isOpen: true,
  opensAtMin: 480,
  closesAtMin: 1200,
}));

type Business = {
  org: string;
  slug: string;
  owner: Person;
  admin: Person;
  staff: string;
  service: string;
  account: string;
};

/** A business with Booking, its hours, a 350-lei service and an active Stripe account. */
async function business(): Promise<Business> {
  const org = uuid();
  orgs.push(org);
  const slug = `b22c-${org.slice(0, 8)}`;
  await adminQuery(
    `INSERT INTO organizations.organization (id, slug, name, created_via, updated_at)
     VALUES ($1::uuid, $2, $3, 'self_service', NOW())`,
    [org, slug, `Salon Aurora ${org.slice(0, 4)}`],
  );
  const owner = await person(org, 'owner');
  const admin = await person(org, 'admin');
  await subscribe(org);
  await setBusinessHours({ sessionToken: owner.token, days: WEEK_OPEN });
  const staff = (await listStaff({ sessionToken: owner.token })).members[0]!.id;
  const service = (
    await createService({
      sessionToken: owner.token,
      name: 'Vopsit',
      durationMinutes: 60,
      priceMinor: 35000,
    } as never)
  ).id;
  const account = `acct_${org.replace(/-/g, '').slice(0, 16)}`;
  await adminQuery(
    `INSERT INTO booking.stripe_account
       (organization_id, stripe_account_id, status, display_name, ever_active, connected_by_user_id)
     VALUES ($1, $2, 'active', 'Salon Aurora SRL', true, $3)`,
    [org, account, owner.userId],
  );
  return { org, slug, owner, admin, staff, service, account };
}

let n = 0;
/** A time three days ahead (past any notice), at hh:00 UTC (10:00–18:00 in Bucharest). */
function at(hourUtc: number): Date {
  const d = new Date(Date.now() + 3 * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}
const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');

/** The client books on the public page and types the code from the e-mail. */
async function book(b: Business, hourUtc: number) {
  n += 1;
  const who = {
    name: `Client Avans ${n}`,
    phone: `+4073${String(1000000 + n)}`,
    email: `avans-${n}-${uuid().slice(0, 6)}@test.local`,
  };
  const hold = await startPublicBooking({
    slug: b.slug,
    serviceId: b.service,
    staffMemberId: b.staff,
    startsAt: iso(at(hourUtc)),
    captchaToken: 'ok',
    ip: `198.51.100.${n % 250}`,
    ...who,
  });
  const mail = mailbox.to(who.email).at(-1)!;
  const code = /: (\d{6})$/.exec(mail.subject)![1]!;
  return { result: await verifyPublicBooking({ slug: b.slug, holdId: hold.holdId, code }), who };
}

const checkout = async (appointmentId: string) =>
  (
    await adminQuery<{ id: string; checkout_session_id: string; state: string; due_at: Date }>(
      `SELECT id, checkout_session_id, state, due_at FROM booking.deposit_checkout
        WHERE appointment_id = $1`,
      [appointmentId],
    )
  )[0];

const paidEvent = (
  b: Business,
  sessionId: string,
  paymentIntentId: string,
  account = b.account,
) => ({
  eventId: `evt_${uuid().slice(0, 8)}`,
  type: 'checkout.session.completed',
  accountId: account,
  sessionId,
  paid: true,
  paymentIntentId,
});

let A: Business;
let B: Business;

beforeAll(async () => {
  configureAccess({ entitlementProvider: { isEnabled: async () => true } });
  configurePublicBooking({ captcha: async (token) => token === 'ok' });
  setDepositGatewayForTests(stripe);
  A = await business();
  B = await business();
});

beforeEach(() => {
  stripe.failNext = false;
  stripe.failRefunds = false;
});

afterAll(async () => {
  configurePublicBooking({});
  setDepositGatewayForTests(null);
  for (const table of [
    // B.22d: the deposit e-mails queued
    'client_message',
    'stripe_refund',
    'appointment_fee',
    'fee_settings',
    'deposit_checkout',
    'deposit_settings',
    'stripe_account',
    'appointment_payment',
    'manage_token',
    'public_hold',
    'appointment_resource',
    'appointment_history',
    'appointment',
    'appointment_counter',
    'client',
    'settings',
    'staff_member',
    'business_hours',
    'service',
    'outbox_events',
  ]) {
    await adminQuery(`DELETE FROM booking.${table} WHERE organization_id = ANY($1::uuid[])`, [
      orgs,
    ]).catch(() => {});
  }
  await adminQuery(
    `DELETE FROM access.application_access WHERE organization_id = ANY($1::uuid[])`,
    [orgs],
  );
  await adminQuery(`DELETE FROM organizations.organization WHERE id = ANY($1::uuid[])`, [orgs]);
  await closeBookingPool();
  await closeAuditPools();
  await adminPool.end();
});

/** A deposit of 70 lei (20% of 350 lei) asked, the client books and pays: „Confirmată”. */
async function paidBooking(b: Business, hourUtc: number) {
  const { result, who } = await book(b, hourUtc);
  expect(result.status).toBe('awaiting_payment');
  const c = (await checkout(result.appointmentId))!;
  const pi = stripe.pay(c.checkout_session_id);
  expect(await handleDepositEvent(paidEvent(b, c.checkout_session_id, pi))).toBe('paid');
  return { id: result.appointmentId, pi, who };
}

const refundsOf = (appointmentId: string) =>
  adminQuery<{ amount_minor: number; reason: string; state: string; attempts: number }>(
    `SELECT amount_minor, reason, state, attempts FROM booking.stripe_refund
      WHERE appointment_id = $1 ORDER BY created_at, id`,
    [appointmentId],
  );

const feesOf = (appointmentId: string) =>
  adminQuery<{ kind: string; amount_minor: number; created_by_user_id: string | null }>(
    `SELECT kind, amount_minor, created_by_user_id FROM booking.appointment_fee
      WHERE appointment_id = $1 ORDER BY created_at, id`,
    [appointmentId],
  );

/** The appointment starts soon (inside the free cancellation) or has started (a no-show). */
const startIn = (appointmentId: string, minutes: number) =>
  adminQuery(
    `UPDATE booking.appointment
        SET starts_at = now() + make_interval(mins => $2),
            ends_at = now() + make_interval(mins => $2 + 60)
      WHERE id = $1`,
    [appointmentId, minutes],
  );

const balance = async (b: Business, appointmentId: string) =>
  (await getAppointmentPayments({ sessionToken: b.admin.token, appointmentId })).balance;

describe('B.22c — the fees in Setări · „Plăți și avans”', () => {
  it('off by default; fixed or 10–100%; the amount required when on; T1', async () => {
    for (const b of [A, B]) {
      await setDepositSettings({
        sessionToken: b.admin.token,
        enabled: true,
        kind: 'percent',
        percent: 20,
      });
    }
    expect(await getFeeSettings({ sessionToken: A.admin.token })).toMatchObject({
      lateCancel: { enabled: false },
      noShow: { enabled: false },
      currency: 'RON',
      updatedAt: null,
    });
    const e = await setFeeSettings({
      sessionToken: A.admin.token,
      noShow: { enabled: true, kind: 'percent' },
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(InvalidInput);
    expect((e as InvalidInput).field).toBe('noShow.percent');
    await expect(
      setFeeSettings({ sessionToken: A.admin.token, noShow: { percent: 120 } }),
    ).rejects.toBeInstanceOf(InvalidInput);
    const s = await setFeeSettings({
      sessionToken: A.admin.token,
      lateCancel: { enabled: true, kind: 'fixed', amountMinor: 5000 },
      noShow: { enabled: true, kind: 'percent', percent: 30 },
    });
    expect(s.lateCancel).toEqual({
      enabled: true,
      kind: 'fixed',
      amountMinor: 5000,
      percent: null,
    });
    expect(s.noShow).toEqual({ enabled: true, kind: 'percent', amountMinor: null, percent: 30 });
    // T1: the other business still has none
    expect((await getFeeSettings({ sessionToken: B.admin.token })).noShow.enabled).toBe(false);
  });
});

describe('B.22c — the refunds of a cancellation', () => {
  it('the salon cancels → the deposit back in full, to the card, once', async () => {
    const { id, pi } = await paidBooking(A, 8);
    await cancelAppointment({ sessionToken: A.admin.token, appointmentId: id, by: 'business' });
    expect(await refundsOf(id)).toEqual([
      { amount_minor: 7000, reason: 'salon_cancel', state: 'done', attempts: 0 },
    ]);
    expect(stripe.refunds.filter((r) => r.paymentIntentId === pi)).toMatchObject([
      { accountId: A.account, amountMinor: 7000 },
    ]);
    const money = await getAppointmentPayments({ sessionToken: A.admin.token, appointmentId: id });
    expect(money.payments.map((p) => [p.kind, p.amountMinor, p.method, p.online])).toEqual([
      ['payment', 7000, 'card', true],
      ['refund', 7000, 'card', true],
    ]);
    expect(money.payments[1]!.recordedByUserId).toBe(null);
    expect(money.balance).toMatchObject({ netMinor: 0, feesMinor: 0, outstandingMinor: 0 });
    // the job finds nothing more to send
    await runDepositExpiryJob();
    expect(stripe.refunds.filter((r) => r.paymentIntentId === pi)).toHaveLength(1);
  });

  it('the client cancels within the free cancellation → in full, no fee', async () => {
    const { id } = await paidBooking(A, 9);
    await cancelAppointment({ sessionToken: A.admin.token, appointmentId: id, by: 'client' });
    expect(await refundsOf(id)).toMatchObject([
      { amount_minor: 7000, reason: 'client_cancel', state: 'done' },
    ]);
    expect(await feesOf(id)).toEqual([]);
  });

  it('late: the deposit kept up to the 50-lei fee, the 20 lei above it back', async () => {
    const { id } = await paidBooking(A, 10);
    await startIn(id, 120);
    await cancelAppointment({ sessionToken: A.admin.token, appointmentId: id, by: 'client' });
    expect(await feesOf(id)).toEqual([
      { kind: 'late_cancel', amount_minor: 5000, created_by_user_id: null },
    ]);
    expect(await refundsOf(id)).toMatchObject([
      { amount_minor: 2000, reason: 'fee_excess', state: 'done' },
    ]);
    expect(await balance(A, id)).toMatchObject({
      netMinor: 5000,
      feesMinor: 5000,
      outstandingMinor: 0,
    });
    // the fee is settled by the deposit: nothing more to add
    await expect(
      chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'fee' }),
    ).rejects.toEqual(new Conflict('fee_already_set'));
  });

  it('late with the fee off: the whole deposit kept (the policy shown to the client)', async () => {
    const { id } = await paidBooking(B, 8);
    await startIn(id, 120);
    await cancelAppointment({ sessionToken: B.admin.token, appointmentId: id, by: 'client' });
    expect(await feesOf(id)).toMatchObject([{ kind: 'late_cancel', amount_minor: 7000 }]);
    expect(await refundsOf(id)).toEqual([]);
  });

  it('the rule „any time before”: a late cancellation is refunded in full', async () => {
    await setDepositSettings({ sessionToken: B.admin.token, refund: 'before' });
    const { id } = await paidBooking(B, 9);
    await startIn(id, 200);
    await cancelAppointment({ sessionToken: B.admin.token, appointmentId: id, by: 'client' });
    expect(await refundsOf(id)).toMatchObject([{ amount_minor: 7000, reason: 'client_cancel' }]);
    expect(await feesOf(id)).toEqual([]);
    await setDepositSettings({ sessionToken: B.admin.token, refund: 'window' });
  });

  it('a fee above the deposit: the rest a balance only if the team says so', async () => {
    await setFeeSettings({
      sessionToken: A.admin.token,
      lateCancel: { enabled: true, kind: 'fixed', amountMinor: 10000 },
    });
    const { id } = await paidBooking(A, 11);
    await startIn(id, 200);
    await cancelAppointment({ sessionToken: A.admin.token, appointmentId: id, by: 'client' });
    expect(await feesOf(id)).toMatchObject([{ amount_minor: 7000, created_by_user_id: null }]);
    expect((await balance(A, id)).outstandingMinor).toBe(0);
    expect(
      await chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'fee' }),
    ).toEqual({ kind: 'late_cancel', feeMinor: 3000, refundMinor: 0 });
    expect(await balance(A, id)).toMatchObject({ feesMinor: 10000, outstandingMinor: 3000 });
    // „Încasează” the balance on a cancelled appointment; then nothing more can be collected
    await recordPayment({
      sessionToken: A.admin.token,
      appointmentId: id,
      amountMinor: 3000,
      method: 'cash',
    });
    await expect(
      recordPayment({
        sessionToken: A.admin.token,
        appointmentId: id,
        amountMinor: 100,
        method: 'cash',
      }),
    ).rejects.toEqual(new Conflict('appointment_cancelled'));
    await setFeeSettings({
      sessionToken: A.admin.token,
      lateCancel: { enabled: true, kind: 'fixed', amountMinor: 5000 },
    });
  });
});

describe('B.22c — „Nu a venit”', () => {
  it('the fee (30% of 350 = 105 lei): the deposit kept, the rest 35 lei a balance', async () => {
    const { id } = await paidBooking(A, 12);
    await startIn(id, -30);
    await markNoShow({ sessionToken: A.admin.token, appointmentId: id });
    expect(
      await chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'fee' }),
    ).toEqual({ kind: 'no_show', feeMinor: 10500, refundMinor: 0 });
    expect(await feesOf(id)).toEqual([
      { kind: 'no_show', amount_minor: 10500, created_by_user_id: A.admin.userId },
    ]);
    expect(await balance(A, id)).toMatchObject({
      netMinor: 7000,
      feesMinor: 10500,
      outstandingMinor: 3500,
    });
    // one choice per appointment
    await expect(
      chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'none' }),
    ).rejects.toEqual(new Conflict('fee_already_set'));
  });

  it('no fee: the deposit back in full', async () => {
    const { id } = await paidBooking(A, 13);
    await startIn(id, -100);
    await markNoShow({ sessionToken: A.admin.token, appointmentId: id });
    expect(
      await chargeAppointmentFee({
        sessionToken: A.admin.token,
        appointmentId: id,
        choice: 'none',
      }),
    ).toEqual({ kind: 'no_show', feeMinor: 0, refundMinor: 7000 });
    expect(await refundsOf(id)).toMatchObject([{ reason: 'no_fee', state: 'done' }]);
    expect(await balance(A, id)).toMatchObject({ netMinor: 0, outstandingMinor: 0 });
    // „Fără taxă” goes against the policy shown („salonul păstrează avansul”): who chose it, audited
    const trail = await adminQuery<{
      actor_id: string;
      metadata: { fee: Record<string, unknown> };
    }>(
      `SELECT actor_id, metadata FROM audit.audit_log
        WHERE target_id = $1 AND action = 'booking.appointment_updated' AND metadata ? 'fee'`,
      [id],
    );
    expect(trail).toHaveLength(1);
    expect(trail[0]!.actor_id).toBe(A.admin.userId);
    expect(trail[0]!.metadata.fee).toEqual({
      kind: 'no_show',
      choice: 'none',
      feeMinor: 0,
      refundMinor: 7000,
    });
  });

  it('a fee smaller than the deposit: the part above it back', async () => {
    await setFeeSettings({
      sessionToken: A.admin.token,
      noShow: { enabled: true, kind: 'fixed', amountMinor: 4000 },
    });
    const { id } = await paidBooking(A, 14);
    await startIn(id, -170);
    await markNoShow({ sessionToken: A.admin.token, appointmentId: id });
    expect(
      await chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'fee' }),
    ).toEqual({ kind: 'no_show', feeMinor: 4000, refundMinor: 3000 });
    expect(await refundsOf(id)).toMatchObject([{ amount_minor: 3000, reason: 'fee_excess' }]);
  });

  it('not a no-show nor a late cancellation → fee_not_applicable; T1', async () => {
    const { id } = await paidBooking(A, 15);
    await expect(
      chargeAppointmentFee({ sessionToken: A.admin.token, appointmentId: id, choice: 'fee' }),
    ).rejects.toEqual(new Conflict('fee_not_applicable'));
    // T1: another business's appointment is not found
    await expect(
      chargeAppointmentFee({ sessionToken: B.admin.token, appointmentId: id, choice: 'fee' }),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});

describe('B.22c — „Rambursează…” on the deposit, and Stripe down', () => {
  it('to the card through Stripe, with the note; never more than what can go back', async () => {
    const { id } = await paidBooking(B, 10);
    const money = await getAppointmentPayments({ sessionToken: B.admin.token, appointmentId: id });
    const deposit = money.payments[0]!;
    const r = await recordRefund({
      sessionToken: B.admin.token,
      appointmentId: id,
      amountMinor: 2000,
      method: 'cash',
      note: 'Gest pentru client',
      refundOfPaymentId: deposit.id,
    });
    expect(r.payment).toMatchObject({
      kind: 'refund',
      amountMinor: 2000,
      method: 'card',
      online: true,
      note: 'Gest pentru client',
      recordedByUserId: B.admin.userId,
    });
    expect(r.balance.netMinor).toBe(5000);
    await expect(
      recordRefund({
        sessionToken: B.admin.token,
        appointmentId: id,
        amountMinor: 6000,
        method: 'card',
        refundOfPaymentId: deposit.id,
      }),
    ).rejects.toEqual(new Conflict('refund_exceeds_paid'));
    // Stripe refusing: nothing written, the team told
    stripe.failRefunds = true;
    await expect(
      recordRefund({
        sessionToken: B.admin.token,
        appointmentId: id,
        amountMinor: 1000,
        method: 'card',
        refundOfPaymentId: deposit.id,
      }),
    ).rejects.toEqual(new Conflict('stripe_refund_failed'));
    expect((await refundsOf(id)).map((x) => x.state)).toEqual(['done', 'failed']);
    expect((await balance(B, id)).netMinor).toBe(5000);
  });

  it('a cancellation while Stripe is down: the refund waits, the job sends it once', async () => {
    const { id, pi } = await paidBooking(B, 11);
    stripe.failRefunds = true;
    await cancelAppointment({ sessionToken: B.admin.token, appointmentId: id, by: 'business' });
    expect(await refundsOf(id)).toMatchObject([{ state: 'pending', attempts: 1 }]);
    const failing = await runDepositExpiryJob();
    expect(failing.failed.length).toBeGreaterThanOrEqual(1);
    stripe.failRefunds = false;
    const report = await runDepositExpiryJob();
    expect(report.stripeRefundsDone).toBeGreaterThanOrEqual(1);
    expect(await refundsOf(id)).toMatchObject([{ state: 'done', amount_minor: 7000 }]);
    await runDepositExpiryJob();
    expect(stripe.refunds.filter((r) => r.paymentIntentId === pi)).toHaveLength(1);
  });

  it('in the database: the fees insert only, no DELETE, RLS on the new tables', async () => {
    const rights = await adminQuery<{ any: boolean }>(
      `SELECT has_table_privilege('booking_rw', 'booking.appointment_fee', 'DELETE') OR
              has_table_privilege('booking_rw', 'booking.appointment_fee', 'UPDATE') OR
              has_table_privilege('booking_rw', 'booking.stripe_refund', 'DELETE') OR
              has_table_privilege('booking_rw', 'booking.fee_settings', 'DELETE') AS any`,
    );
    expect(rights[0]!.any).toBe(false);
    const rls = await adminQuery<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class
        WHERE relnamespace = 'booking'::regnamespace
          AND relname IN ('fee_settings', 'appointment_fee', 'stripe_refund') ORDER BY relname`,
    );
    expect(rls).toHaveLength(3);
    expect(rls.every((r) => r.relrowsecurity)).toBe(true);
  });
});

describe('B.22d — the deposit e-mails', () => {
  const t = emailMessages('ro').booking;
  const lei = (minor: number) => formatMoney(minor, 'RON', 'ro');
  const messagesOf = (appointmentId: string) =>
    adminQuery<{ kind: string; dedupe_key: string; state: string; reason: string | null }>(
      `SELECT kind, dedupe_key, state, reason FROM booking.client_message
        WHERE appointment_id = $1 ORDER BY created_at, kind`,
      [appointmentId],
    );

  beforeEach(() => {
    stripe.card = { brand: 'Visa', last4: '4242' };
    stripe.failCard = false;
  });

  it('paid → „Am primit avansul” with the amount, the card and the rest; no second confirmation', async () => {
    const { id, who } = await paidBooking(B, 12);
    await runClientEmailJob();
    await runClientEmailJob();
    // the e-mails after the code: only „Am primit avansul” (once), never „Programarea e confirmată”
    const mails = mailbox.to(who.email).filter((m) => !/\d{6}$/.test(m.subject));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject.startsWith(fill(t.paid.title, { amount: lei(7000) }))).toBe(true);
    const text = mails[0]!.text;
    expect(text).toContain(`${t.k.amount}: ${lei(7000)}`);
    expect(text).toContain(`${t.k.card}: Visa ···· 4242`);
    expect(text).toContain(`${t.k.rest}: ${lei(28000)}`);
    expect(text).toContain(`${t.paid.receipt}: https://pay.stripe.com/receipts/test`);
    expect(text).toContain(`${t.manage}: `);
    expect(await messagesOf(id)).toEqual([
      { kind: 'deposit_paid', dedupe_key: `deposit_paid:${id}`, state: 'sent', reason: null },
    ]);
  });

  it('the salon cancels → „Avansul a fost rambursat”, with the card; without it when Stripe fails', async () => {
    const { id, who } = await paidBooking(B, 13);
    await runClientEmailJob();
    await cancelAppointment({ sessionToken: B.admin.token, appointmentId: id, by: 'business' });
    stripe.failCard = true;
    await runClientEmailJob();
    const refunded = mailbox
      .to(who.email)
      .filter((m) => m.subject.startsWith(fill(t.refunded.title, { amount: lei(7000) })));
    expect(refunded).toHaveLength(1);
    // Stripe did not give the card: the lead without the digits, no card row
    expect(refunded[0]!.text).toContain(t.refunded.leadNoCard);
    expect(refunded[0]!.text).not.toContain('····');
    const [r] = await adminQuery<{ id: string }>(
      `SELECT id FROM booking.stripe_refund WHERE appointment_id = $1`,
      [id],
    );
    expect((await messagesOf(id)).map((m) => [m.kind, m.dedupe_key, m.state])).toEqual(
      expect.arrayContaining([
        ['deposit_paid', `deposit_paid:${id}`, 'sent'],
        ['deposit_refunded', `deposit_refunded:r:${r!.id}`, 'sent'],
      ]),
    );
  });

  it('a partial refund (late, the 50-lei fee kept) names the 20 lei refunded and the card', async () => {
    const { id, who } = await paidBooking(A, 16);
    await startIn(id, 60);
    await cancelAppointment({ sessionToken: A.admin.token, appointmentId: id, by: 'client' });
    expect(await refundsOf(id)).toMatchObject([
      { amount_minor: 2000, reason: 'fee_excess', state: 'done' },
    ]);
    await runClientEmailJob();
    const refunded = mailbox
      .to(who.email)
      .filter((m) => m.subject.startsWith(fill(t.refunded.title, { amount: lei(2000) })));
    expect(refunded).toHaveLength(1);
    expect(refunded[0]!.text).toContain(fill(t.refunded.lead, { last4: '4242' }));
    expect(refunded[0]!.text).toContain(`${t.k.card}: Visa ···· 4242`);
  });

  it('not paid in time → „Timpul pentru plată a expirat”; paid later → refunded, its own e-mail', async () => {
    const { result, who } = await book(B, 15);
    const c = (await checkout(result.appointmentId))!;
    await adminQuery(
      `UPDATE booking.deposit_checkout SET due_at = now() - interval '1 minute' WHERE id = $1`,
      [c.id],
    );
    await adminQuery(
      `UPDATE booking.appointment SET payment_due_at = now() - interval '1 minute' WHERE id = $1`,
      [result.appointmentId],
    );
    await runDepositExpiryJob();
    // the money comes after the time ran out: refunded in full by the job
    const pi = stripe.pay(c.checkout_session_id);
    expect(await handleDepositEvent(paidEvent(B, c.checkout_session_id, pi))).toBe('refund_due');
    await runDepositExpiryJob();
    await runClientEmailJob();
    const subjects = mailbox.to(who.email).map((m) => m.subject);
    expect(subjects.filter((x) => x.startsWith(t.expired.title))).toHaveLength(1);
    expect(
      subjects.filter((x) => x.startsWith(fill(t.refunded.title, { amount: lei(7000) }))),
    ).toHaveLength(1);
    expect(subjects.filter((x) => x.startsWith(t.confirmed.title))).toHaveLength(0);
    const expired = mailbox.to(who.email).find((m) => m.subject.startsWith(t.expired.title))!;
    expect(expired.text).toContain(t.expired.lead);
    expect(expired.text).toContain(`${t.cancelSalon.cta}: `);
    expect((await messagesOf(result.appointmentId)).map((m) => [m.kind, m.dedupe_key])).toEqual(
      expect.arrayContaining([
        ['deposit_expired', `deposit_expired:${result.appointmentId}`],
        ['deposit_refunded', `deposit_refunded:c:${c.id}`],
      ]),
    );
  });
});
