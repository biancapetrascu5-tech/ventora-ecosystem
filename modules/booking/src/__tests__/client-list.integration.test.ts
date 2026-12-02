import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { configureAccess } from '@ventora/access';
import { Conflict, InvalidInput } from '@ventora/errors';
import {
  blockClient,
  createAppointment,
  createClient,
  createService,
  eraseClient,
  listClients,
  listStaff,
  markNoShow,
  mergeClients,
  setBehaviorNoteSettings,
  setBusinessHours,
} from '../contract/index.js';
import { closeBookingPool } from '../server/db.js';

/*
 * Lot B.7c — the list of clients (BookingClients, S149) on a real Postgres: the row, the filters
 * with their counts, the search, the sort, the pages; the rule „a member sees only their clients”
 * checked on the server (decision of the founder, 14.11); T1.
 */

const adminPool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 2,
});

async function adminQuery<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await adminPool.query(sql, params)).rows as T[];
}

const uuid = () => crypto.randomUUID();
const orgs: string[] = [];

async function createUser(name: string, twoFactorEnabled = false) {
  const id = uuid();
  await adminQuery(
    `INSERT INTO identity.users (id, name, email, email_verified, two_factor_enabled, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, NOW(), NOW())`,
    [id, name, `b7l-${id}@test.local`, twoFactorEnabled],
  );
  return id;
}

async function createSession(userId: string, organizationId: string) {
  const token = uuid();
  await adminQuery(
    `INSERT INTO identity.sessions (id, user_id, token, expires_at, created_at, updated_at, active_organization_id)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour', NOW(), NOW(), $4::uuid)`,
    [uuid(), userId, token, organizationId],
  );
  return token;
}

async function createOrg() {
  const id = uuid();
  orgs.push(id);
  await adminQuery(
    `INSERT INTO organizations.organization (id, slug, name, created_via, updated_at)
     VALUES ($1::uuid, $2, $3, 'self_service', NOW())`,
    [id, `b7l-${id.slice(0, 8)}`, `B7L ${id.slice(0, 8)}`],
  );
  return id;
}

type Role = 'owner' | 'admin' | 'member' | 'external_collaborator';
type Person = { userId: string; token: string };

async function person(organizationId: string, role: Role, name: string): Promise<Person> {
  const userId = await createUser(name, role === 'owner');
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
  return { userId, token: await createSession(userId, organizationId) };
}

async function refusal(p: Promise<unknown>): Promise<string> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  if (e instanceof InvalidInput) {
    return `${e.field}:${e.message.startsWith('Invalid value') ? 'invalid' : e.message}`;
  }
  if (e instanceof Conflict) return e.message;
  throw new Error(`expected a refusal, got ${String(e)}`);
}

const founder = uuid();
let planId: string | null = null;

/** A published plan version with booking and 1000 appointments a month, and a subscription. */
async function subscribe(organizationId: string) {
  planId ??= (
    await adminQuery<{ id: string }>(
      `INSERT INTO commercial.plan (code, name, created_by_founder_id) VALUES ($1, 'B7L', $2) RETURNING id`,
      [`b7l-${uuid().slice(0, 8)}`, founder],
    )
  )[0]!.id;
  const [{ id }] = await adminQuery<{ id: string }>(
    `INSERT INTO commercial.plan_version (plan_id, version_number, created_by_founder_id)
     SELECT $1, COALESCE(max(version_number), 0) + 1, $2 FROM commercial.plan_version WHERE plan_id = $1
     RETURNING id`,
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

let A: { org: string; owner: Person; member: Person };
let B: { org: string; owner: Person };
let staffOwner: string;
let staffMember: string;
let svcA: string;

beforeAll(async () => {
  configureAccess({ entitlementProvider: { isEnabled: async () => true } });
  const orgA = await createOrg();
  A = {
    org: orgA,
    owner: await person(orgA, 'owner', 'Ana Owner'),
    member: await person(orgA, 'member', 'Mara Member'),
  };
  const orgB = await createOrg();
  B = { org: orgB, owner: await person(orgB, 'owner', 'Bogdan Owner') };
  await subscribe(orgA);
  await subscribe(orgB);
  await setBusinessHours({ sessionToken: A.owner.token, days: WEEK_OPEN });
  const staff = (await listStaff({ sessionToken: A.owner.token })).members;
  staffOwner = staff.find((m) => m.userId === A.owner.userId)!.id;
  staffMember = staff.find((m) => m.userId === A.member.userId)!.id;
  svcA = (
    await createService({
      sessionToken: A.owner.token,
      name: 'Tuns',
      durationMinutes: 30,
      priceMinor: 5000,
    } as never)
  ).id;
});

afterAll(async () => {
  for (const table of [
    'client_block',
    'client_note_removal',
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
  await adminPool.end();
});

let phoneN = 0;
async function newClient(name: string, token = A.owner.token, email?: string) {
  phoneN += 1;
  return (
    await createClient({
      sessionToken: token,
      name,
      phone: `+4071500${String(phoneN).padStart(4, '0')}`,
      ...(email ? { email } : {}),
    })
  ).id;
}

/** A fresh half hour, `days` from now (negative: in the past), 08:00–19:30 local in winter. */
let slot = 0;
function when(days: number) {
  slot += 1;
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(6 + Math.floor((slot % 24) / 2), (slot % 2) * 30, 0, 0);
  return d.toISOString().replace('.000Z', 'Z');
}

async function book(clientId: string, days: number, staff = staffOwner) {
  return createAppointment({
    sessionToken: A.owner.token,
    id: uuid(),
    staffMemberId: staff,
    serviceId: svcA,
    clientId,
    startsAt: when(days),
  } as never);
}

/** A completed visit `days` ago (the fixture sets the final state with the triggers off). */
async function visit(clientId: string, days: number, staff = staffOwner) {
  const a = await book(clientId, -days, staff);
  await adminQuery(
    `BEGIN;
     SET LOCAL session_replication_role = replica;
     UPDATE booking.appointment SET status = 'completed', status_changed_at = ends_at
      WHERE id = '${a.id}';
     COMMIT;`,
  );
  return a.id;
}

async function noShow(clientId: string, days: number) {
  const a = await book(clientId, -days);
  await markNoShow({ sessionToken: A.owner.token, appointmentId: a.id });
}

const list = (token: string, extra: Record<string, unknown> = {}) =>
  listClients({ sessionToken: token, ...extra } as never);

describe('B.7c — the list of clients', () => {
  let ioana: string;
  let dan: string;
  let elena: string;
  let mihai: string;
  let mine: string;

  it('the rows: last visit, next appointment, visits; the default sort by the last visit', async () => {
    ioana = await newClient('Ioana Pop', A.owner.token, 'ioana.pop@test.local');
    await visit(ioana, 10);
    await visit(ioana, 3);
    await book(ioana, 5);
    dan = await newClient('Dan Abuz');
    await visit(dan, 20);
    elena = await newClient('Elena Rar'); // no visit yet
    mihai = await newClient('Mihai Vechi');
    await visit(mihai, 250, staffMember); // more than 6 months ago, with the member
    const all = await list(A.owner.token);
    expect(all.scope).toBe('all');
    expect(all.pageSize).toBe(20);
    expect(all.items.map((c) => c.name)).toEqual([
      'Ioana Pop',
      'Dan Abuz',
      'Mihai Vechi',
      'Elena Rar',
    ]);
    const row = all.items[0]!;
    expect(row).toMatchObject({ id: ioana, visits: 2, highRisk: false, blocked: false });
    expect(row.lastVisitAt!.getTime()).toBeLessThan(Date.now());
    expect(row.nextAppointmentAt!.getTime()).toBeGreaterThan(Date.now());
    expect(all.items[3]).toMatchObject({
      name: 'Elena Rar',
      visits: 0,
      lastVisitAt: null,
      nextAppointmentAt: null,
    });
    expect(all.counts).toEqual({ all: 4, upcoming: 1, highRisk: 0, blocked: 0, inactive: 1 });
    // the other sorts
    expect((await list(A.owner.token, { sort: 'name' })).items.map((c) => c.name)).toEqual([
      'Dan Abuz',
      'Elena Rar',
      'Ioana Pop',
      'Mihai Vechi',
    ]);
    expect((await list(A.owner.token, { sort: 'visits' })).items[0]!.name).toBe('Ioana Pop');
    expect((await list(A.owner.token, { sort: 'name', dir: 'desc' })).items[0]!.name).toBe(
      'Mihai Vechi',
    );
  });

  it('the filters with their counts: upcoming, high risk, blocked, no visit for 6 months', async () => {
    await setBehaviorNoteSettings({ sessionToken: A.owner.token, enabled: true });
    await noShow(dan, 1);
    await noShow(dan, 2);
    await blockClient({
      sessionToken: A.owner.token,
      clientId: elena,
      reason: 'A jignit personalul',
    });
    const all = await list(A.owner.token);
    expect(all.counts).toEqual({ all: 4, upcoming: 1, highRisk: 1, blocked: 1, inactive: 1 });
    expect(all.items.find((c) => c.id === dan)).toMatchObject({ highRisk: true, blocked: false });
    expect(all.items.find((c) => c.id === elena)).toMatchObject({ highRisk: false, blocked: true });
    const pick = async (filter: string) =>
      (await list(A.owner.token, { filter })).items.map((c) => c.id);
    expect(await pick('upcoming')).toEqual([ioana]);
    expect(await pick('high_risk')).toEqual([dan]);
    expect(await pick('blocked')).toEqual([elena]);
    expect(await pick('inactive')).toEqual([mihai]);
    const risky = await list(A.owner.token, { filter: 'high_risk' });
    expect(risky.total).toBe(1);
    // the counts stay the counts of every filter
    expect(risky.counts.all).toBe(4);
  });

  it('the search: name, e-mail, phone digits; the counts follow the search', async () => {
    expect((await list(A.owner.token, { query: 'ioana' })).items.map((c) => c.id)).toEqual([ioana]);
    expect((await list(A.owner.token, { query: 'pop@test' })).items.map((c) => c.id)).toEqual([
      ioana,
    ]);
    const phone = (await list(A.owner.token, { query: 'Dan' })).items[0]!.phone!;
    expect((await list(A.owner.token, { query: phone.slice(-6) })).items.map((c) => c.id)).toEqual([
      dan,
    ]);
    const none = await list(A.owner.token, { query: 'nimeni%_' });
    expect(none).toMatchObject({ items: [], total: 0 });
    expect(none.counts).toEqual({ all: 0, upcoming: 0, highRisk: 0, blocked: 0, inactive: 0 });
  });

  it('a member sees only their clients (appointments with them, or added by them), no note, no blocks', async () => {
    mine = await newClient('Clienta Marei', A.member.token);
    const own = await list(A.member.token);
    expect(own.scope).toBe('own');
    expect(own.items.map((c) => c.id).sort()).toEqual([mihai, mine].sort());
    expect(own.counts).toEqual({ all: 2, upcoming: 0, highRisk: null, blocked: null, inactive: 1 });
    expect(own.items.every((c) => !c.highRisk && !c.blocked)).toBe(true);
    // a client of the owner with the note: never in the member's list, not even by search
    expect((await list(A.member.token, { query: 'Dan' })).items).toEqual([]);
    // a booking with the member makes the client theirs; still without the note
    await book(dan, 7, staffMember);
    const after = await list(A.member.token);
    expect(after.items.find((c) => c.id === dan)).toMatchObject({
      highRisk: false,
      blocked: false,
    });
    // the filters of the note and the blocks are refused to the member
    for (const filter of ['high_risk', 'blocked']) {
      expect(await refusal(list(A.member.token, { filter }))).toBe('filter:not_allowed');
    }
  });

  it('merged and erased clients are not listed; the merged one’s visits count for the kept client', async () => {
    const dup = await newClient('Ioana P.');
    await visit(dup, 40);
    await mergeClients({ sessionToken: A.owner.token, keepClientId: ioana, mergeClientId: dup });
    const all = await list(A.owner.token);
    expect(all.items.some((c) => c.id === dup)).toBe(false);
    expect(all.items.find((c) => c.id === ioana)!.visits).toBe(3);
    const gone = await newClient('De Șters');
    await eraseClient({ sessionToken: A.owner.token, clientId: gone });
    expect((await list(A.owner.token)).items.some((c) => c.id === gone)).toBe(false);
  });

  it('the pages: 20 a page; past the end: empty with the counts; the input is checked; T1', async () => {
    for (let i = 0; i < 18; i += 1) await newClient(`Pagina ${String(i).padStart(2, '0')}`);
    const first = await list(A.owner.token, { sort: 'name' });
    expect(first.items).toHaveLength(20);
    expect(first.total).toBe(first.counts.all);
    const second = await list(A.owner.token, { sort: 'name', page: 2 });
    expect(second.items.length).toBe(first.total - 20);
    expect(second.items.map((c) => c.id)).not.toContain(first.items[19]!.id);
    const past = await list(A.owner.token, { page: 9 });
    expect(past.items).toEqual([]);
    expect(past.counts.all).toBe(first.counts.all);
    for (const [extra, why] of [
      [{ filter: 'vip' }, 'filter:invalid'],
      [{ sort: 'phone' }, 'sort:invalid'],
      [{ dir: 'up' }, 'dir:invalid'],
      [{ page: 0 }, 'page:invalid'],
      [{ page: 1.5 }, 'page:invalid'],
      [{ query: 'x'.repeat(121) }, 'query:too_long'],
    ] as const) {
      expect(await refusal(list(A.owner.token, extra))).toBe(why);
    }
    // T1: another business sees none of A's clients
    const other = await list(B.owner.token);
    expect(other.items).toEqual([]);
    expect(other.counts.all).toBe(0);
  });
});
