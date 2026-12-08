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
import { CaptureEmailAdapter, setEmailChannel } from '@ventora/notifications';
import {
  configurePublicBooking,
  createService,
  getDepositSettings,
  getPublicFreeSlots,
  handleDepositEvent,
  listStaff,
  resumePublicDeposit,
  runDepositExpiryJob,
  setBusinessHours,
  setDepositSettings,
  startPublicBooking,
  verifyPublicBooking,
} from '../contract/index.js';
import { closeBookingPool } from '../server/db.js';

/*
 * Lot B.22b on a real Postgres, with a fake Stripe (CI has no keys): the deposit at the online
 * booking, on the salon's own account. The code first; the right code → „Așteaptă plata”, the time
 * held 15 minutes; the webhook paid → „Confirmată” and the payment of the appointment, once (the same
 * event twice changes nothing); not paid in time → cancelled and the time free again; paid after the
 * time ran out → refunded in full; no deposit without an active Stripe account; T1.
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
    [userId, role, `b22b-${userId}@test.local`],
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
    `INSERT INTO commercial.plan (code, name, created_by_founder_id) VALUES ($1, 'B22b', $2) RETURNING id`,
    [`b22b-${uuid().slice(0, 8)}`, founder],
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
  const slug = `b22b-${org.slice(0, 8)}`;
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
const localDate = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(d);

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

const appointment = async (id: string) =>
  (
    await adminQuery<{
      status: string;
      deposit_minor: number | null;
      deposit_currency: string | null;
      payment_due_at: Date | null;
      cancel_late: boolean | null;
    }>(
      `SELECT status, deposit_minor, deposit_currency, payment_due_at, cancel_late
         FROM booking.appointment WHERE id = $1`,
      [id],
    )
  )[0]!;

const checkout = async (appointmentId: string) =>
  (
    await adminQuery<{ id: string; checkout_session_id: string; state: string; due_at: Date }>(
      `SELECT id, checkout_session_id, state, due_at FROM booking.deposit_checkout
        WHERE appointment_id = $1`,
      [appointmentId],
    )
  )[0];

/** The time ran out: the checkout and the appointment due a minute ago. */
const runOut = (appointmentId: string) =>
  Promise.all([
    adminQuery(
      `UPDATE booking.deposit_checkout SET due_at = now() - interval '1 minute' WHERE appointment_id = $1`,
      [appointmentId],
    ),
    adminQuery(
      `UPDATE booking.appointment SET payment_due_at = now() - interval '1 minute' WHERE id = $1`,
      [appointmentId],
    ),
  ]);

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
});

afterAll(async () => {
  configurePublicBooking({});
  setDepositGatewayForTests(null);
  for (const table of [
    // B.22d: the deposit e-mails queued
    'client_message',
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

describe('B.22b — Setări · „Plăți și avans”', () => {
  it('off by default; on only with an active Stripe account; the amount required; T1', async () => {
    const s = await getDepositSettings({ sessionToken: A.admin.token });
    expect(s).toMatchObject({ enabled: false, scope: 'all', highRisk: true, refund: 'window' });
    expect(s).toMatchObject({ stripeActive: true, currency: 'RON' });
    const e = await setDepositSettings({ sessionToken: A.admin.token, enabled: true }).catch(
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(InvalidInput);
    expect((e as InvalidInput).field).toBe('amountMinor');
    // without an active account: „Pornește Stripe întâi”
    await adminQuery(
      `UPDATE booking.stripe_account SET status = 'in_review' WHERE organization_id = $1`,
      [A.org],
    );
    await expect(
      setDepositSettings({ sessionToken: A.admin.token, enabled: true, amountMinor: 5000 }),
    ).rejects.toEqual(new Conflict('stripe_not_active'));
    await adminQuery(
      `UPDATE booking.stripe_account SET status = 'active' WHERE organization_id = $1`,
      [A.org],
    );
    const on = await setDepositSettings({
      sessionToken: A.admin.token,
      enabled: true,
      kind: 'fixed',
      amountMinor: 5000,
    });
    expect(on).toMatchObject({ enabled: true, kind: 'fixed', amountMinor: 5000 });
    // the percentage stays within 10–50
    await expect(
      setDepositSettings({ sessionToken: A.admin.token, percent: 60 }),
    ).rejects.toBeInstanceOf(InvalidInput);
    // another business does not see it
    expect((await getDepositSettings({ sessionToken: B.owner.token })).enabled).toBe(false);
  });
});

describe('B.22b — the deposit on the public page', () => {
  it('the right code → „Așteaptă plata”, 50 lei on the salon account, the time held 15 minutes', async () => {
    const { result } = await book(A, 8);
    expect(result.status).toBe('awaiting_payment');
    expect(result.payment).toMatchObject({
      stripeAccountId: A.account,
      amountMinor: 5000,
      currency: 'RON',
    });
    expect(result.payment!.clientSecret).toMatch(/_secret$/);
    const a = await appointment(result.appointmentId);
    expect(a).toMatchObject({
      status: 'awaiting_payment',
      deposit_minor: 5000,
      deposit_currency: 'RON',
    });
    const held = a.payment_due_at!.getTime() - Date.now();
    expect(held).toBeGreaterThan(14 * 60_000);
    expect(held).toBeLessThanOrEqual(15 * 60_000 + 5_000);
    expect(stripe.created.at(-1)).toMatchObject({
      accountId: A.account,
      key: `booking-deposit-${result.appointmentId}`,
    });
    // the time is taken while the client pays
    const free = await getPublicFreeSlots({
      slug: A.slug,
      serviceId: A.service,
      staffMemberId: A.staff,
      from: localDate(at(8)),
      to: localDate(at(8)),
    });
    const slot = free.days
      .flatMap((d) => d.slots)
      .find((s) => s.startsAt.getTime() === at(8).getTime());
    expect(slot?.available ?? false).toBe(false);
  });

  it('paid: the same event twice → one confirmation and one payment of the appointment', async () => {
    const { result } = await book(A, 9);
    const c = (await checkout(result.appointmentId))!;
    const pi = stripe.pay(c.checkout_session_id);
    expect(await handleDepositEvent(paidEvent(A, c.checkout_session_id, pi))).toBe('paid');
    expect(await handleDepositEvent(paidEvent(A, c.checkout_session_id, pi))).toBe('unchanged');
    expect((await appointment(result.appointmentId)).status).toBe('confirmed');
    const payments = await adminQuery<{
      amount_minor: number;
      method: string;
      recorded_by_user_id: string | null;
    }>(
      `SELECT amount_minor, method, recorded_by_user_id FROM booking.appointment_payment
        WHERE appointment_id = $1`,
      [result.appointmentId],
    );
    expect(payments).toEqual([{ amount_minor: 5000, method: 'card', recorded_by_user_id: null }]);
    expect((await checkout(result.appointmentId))!.state).toBe('paid');
  });

  it('an event of another account about the session changes nothing', async () => {
    const { result } = await book(A, 10);
    const c = (await checkout(result.appointmentId))!;
    const pi = stripe.pay(c.checkout_session_id);
    expect(await handleDepositEvent(paidEvent(A, c.checkout_session_id, pi, B.account))).toBe(
      'unchanged',
    );
    expect((await appointment(result.appointmentId)).status).toBe('awaiting_payment');
  });

  it('not paid in time: cancelled (not late), the time free again; resuming gives nothing', async () => {
    const { result } = await book(A, 11);
    expect(await resumePublicDeposit({ slug: A.slug, token: result.manageToken })).toMatchObject({
      amountMinor: 5000,
    });
    await runOut(result.appointmentId);
    const report = await runDepositExpiryJob();
    expect(report.failed).toHaveLength(0);
    expect(await appointment(result.appointmentId)).toMatchObject({
      status: 'cancelled',
      cancel_late: false,
    });
    expect((await checkout(result.appointmentId))!.state).toBe('expired');
    expect(await resumePublicDeposit({ slug: A.slug, token: result.manageToken })).toBe(null);
    const free = await getPublicFreeSlots({
      slug: A.slug,
      serviceId: A.service,
      staffMemberId: A.staff,
      from: localDate(at(11)),
      to: localDate(at(11)),
    });
    const slot = free.days
      .flatMap((d) => d.slots)
      .find((s) => s.startsAt.getTime() === at(11).getTime());
    expect(slot?.available).toBe(true);
  });

  it('paid after the time ran out: never kept — refunded in full, once', async () => {
    const { result } = await book(A, 12);
    const c = (await checkout(result.appointmentId))!;
    await runOut(result.appointmentId);
    await runDepositExpiryJob();
    // the money lands after the expiry (a late webhook)
    const pi = `pi_late_${c.id.slice(0, 8)}`;
    expect(await handleDepositEvent(paidEvent(A, c.checkout_session_id, pi))).toBe('refund_due');
    const report = await runDepositExpiryJob();
    expect(report.refunded).toBe(1);
    await runDepositExpiryJob();
    expect(stripe.refunds.filter((r) => r.paymentIntentId === pi)).toEqual([
      {
        accountId: A.account,
        paymentIntentId: pi,
        amountMinor: null,
        key: `booking-deposit-refund-${c.id}`,
        refundId: expect.stringMatching(/^re_test/) as unknown as string,
      },
    ]);
    expect((await checkout(result.appointmentId))!.state).toBe('refunded');
    expect((await appointment(result.appointmentId)).status).toBe('cancelled');
  });

  it('Stripe failing: the appointment cancelled at once, the client told payment_unavailable', async () => {
    stripe.failNext = true;
    const e = await book(A, 13).catch((x: unknown) => x);
    expect(e).toEqual(new Conflict('payment_unavailable'));
    const rows = await adminQuery<{ status: string }>(
      `SELECT status FROM booking.appointment
        WHERE organization_id = $1 AND starts_at = $2`,
      [A.org, at(13)],
    );
    expect(rows.map((r) => r.status)).toEqual(['cancelled']);
  });

  it('a service not chosen asks nothing; the percentage of the price when it is chosen', async () => {
    await setDepositSettings({
      sessionToken: A.owner.token,
      kind: 'percent',
      percent: 20,
      scope: 'chosen',
      serviceIds: [],
    });
    expect((await book(A, 14)).result.status).toBe('confirmed');
    await setDepositSettings({ sessionToken: A.owner.token, serviceIds: [A.service] });
    const { result } = await book(A, 15);
    expect(result.status).toBe('awaiting_payment');
    // 20% of 350 lei
    expect(result.payment!.amountMinor).toBe(7000);
    await setDepositSettings({ sessionToken: A.owner.token, scope: 'all', kind: 'fixed' });
  });

  it('no deposit without an active Stripe account (disconnected): booked as before', async () => {
    await adminQuery(
      `UPDATE booking.stripe_account SET disconnected_at = now() WHERE organization_id = $1`,
      [A.org],
    );
    try {
      const { result } = await book(A, 16);
      expect(result.status).toBe('confirmed');
      expect(result.payment).toBe(null);
    } finally {
      await adminQuery(
        `UPDATE booking.stripe_account SET disconnected_at = NULL WHERE organization_id = $1`,
        [A.org],
      );
    }
  });

  it('in the database: RLS on the new tables, no DELETE for booking_rw', async () => {
    const rows = await adminQuery<{ t: string; rls: boolean; del: boolean }>(
      `SELECT c.relname AS t, c.relrowsecurity AS rls,
              has_table_privilege('booking_rw', c.oid, 'DELETE') AS del
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'booking' AND c.relname IN ('deposit_settings', 'deposit_checkout')
        ORDER BY 1`,
    );
    expect(rows).toEqual([
      { t: 'deposit_checkout', rls: true, del: false },
      { t: 'deposit_settings', rls: true, del: false },
    ]);
  });
});
