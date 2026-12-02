import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { configureAccess } from '@ventora/access';
import { closeAuditPools } from '@ventora/audit';
import { Conflict, Forbidden, InvalidInput, ResourceNotFound } from '@ventora/errors';
import {
  createLocation,
  locationQuotaResolver,
  resolveOrgContext,
  type LocationQuota,
} from '@ventora/organizations';
import {
  commitQuota,
  freeStockQuota,
  registerOperationResolver,
  releaseQuota,
  reserveQuota,
} from '@ventora/quota';
import {
  archiveClosure,
  countClosureAppointments,
  createAppointment,
  createClosure,
  createService,
  getFreeSlots,
  getLocationSchedule,
  getPublicBookingPage,
  getPublicFreeSlots,
  listClosures,
  listLocationSchedules,
  listStaff,
  moveAppointment,
  setBusinessHours,
  setLocationSchedule,
  setStaffDayOverride,
  setStaffWeeklyHours,
  updateClosure,
  updateStaffMember,
} from '../contract/index.js';
import { closeBookingPool } from '../server/db.js';

/*
 * Lot B.10b on a real Postgres (BookingLocations S150, BookingClosures S150; decisions of the
 * founder, 02.12.2026): the location's own week cuts its members (free slots, bookings, „Azi” on
 * the public page); on a day off of the business or of a location nothing can be booked — not
 * online, not from „Programare nouă” (a member or „Oricine e liber”), not by a move — and the
 * appointments already there stay; the days off do not overlap; the rights, the audit and T1.
 */

const adminPool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 2,
});
const runtimePool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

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
    [id, name, `b10b-${id}@test.local`, twoFactorEnabled],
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
    [id, `b10b-${id.slice(0, 8)}`, `B10b ${id.slice(0, 8)}`],
  );
  return id;
}

type Role = 'owner' | 'admin' | 'member';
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
  if (e instanceof InvalidInput) return `${e.field}:${e.message}`;
  if (e instanceof Conflict) return e.message;
  throw new Error(`expected a refusal, got ${String(e)}`);
}

const founder = uuid();
let planId: string | null = null;

/** A published plan version with booking, 1000 appointments and 2 locations, and a subscription. */
async function subscribe(organizationId: string) {
  planId ??= (
    await adminQuery<{ id: string }>(
      `INSERT INTO commercial.plan (code, name, created_by_founder_id) VALUES ($1, 'B10b', $2) RETURNING id`,
      [`b10b-${uuid().slice(0, 8)}`, founder],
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
     VALUES ($1, 'booking.appointments', 1000), ($1, 'platform.locations', 2)`,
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

async function asBookingRw<T>(organizationId: string, fn: (c: PoolClient) => Promise<T>) {
  const client = await runtimePool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE booking_rw');
    await client.query(`SELECT set_config('app.organization_id', $1, true)`, [organizationId]);
    return await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
  }
}

const quota: LocationQuota = {
  reserve: reserveQuota,
  commit: commitQuota,
  release: releaseQuota,
  free: freeStockQuota,
};
registerOperationResolver('platform.locations', locationQuotaResolver);

const WEEK_OPEN = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
  weekday,
  isOpen: true,
  opensAtMin: 480,
  closesAtMin: 1200,
}));
const NORD_NOON = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
  weekday,
  isOpen: true,
  opensAtMin: 720,
  closesAtMin: 840,
}));

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z');
const localDate = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(d);
/** A local date `days` ahead (Bucharest). */
const dayAhead = (days: number) => localDate(new Date(Date.now() + days * 86_400_000));
/** hh:mm local (Bucharest) on a local date, as an instant. */
function localAt(date: string, hhmm: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  const localHour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Bucharest',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(guess),
  );
  const offset = (localHour - guess.getUTCHours() + 24) % 24;
  return new Date(guess.getTime() - offset * 3_600_000);
}

let A: { org: string; owner: Person; admin: Person; member: Person };
let B: { org: string; owner: Person };
let slug: string;
let centru: string;
let nord: string;
let staffOwner: string;
let staffAdmin: string;
let svc: string;

// a new client each time (one active client per phone number)
let phoneSeq = 100;
const book = (staffMemberId: string, startsAt: Date, extra: object = {}) =>
  createAppointment({
    sessionToken: A.owner.token,
    id: uuid(),
    staffMemberId,
    serviceId: svc,
    client: { name: `Client B10b ${phoneSeq}`, phone: `+40719100${++phoneSeq}` },
    startsAt: iso(startsAt),
    ...extra,
  } as never);

/** The free times (HH:MM) of a member, or of „any”, on one date. */
const times = async (staffMemberId: string, date: string, locationId?: string) =>
  (
    await getFreeSlots({
      sessionToken: A.owner.token,
      serviceId: svc,
      staffMemberId,
      from: date,
      to: date,
      ...(locationId ? { locationId } : {}),
    })
  ).days
    .flatMap((d) => d.slots)
    .filter((s) => s.available)
    .map((s) => s.time);

beforeAll(async () => {
  configureAccess({ entitlementProvider: { isEnabled: async () => true } });
  const orgA = await createOrg();
  A = {
    org: orgA,
    owner: await person(orgA, 'owner', 'Ana Owner'),
    admin: await person(orgA, 'admin', 'Dan Admin'),
    member: await person(orgA, 'member', 'Mara Member'),
  };
  const orgB = await createOrg();
  B = { org: orgB, owner: await person(orgB, 'owner', 'Bea Owner') };
  await subscribe(orgA);
  await subscribe(orgB);
  slug = (
    await adminQuery<{ slug: string }>(
      `SELECT slug FROM organizations.organization WHERE id = $1`,
      [orgA],
    )
  )[0]!.slug;
  await setBusinessHours({ sessionToken: A.owner.token, days: WEEK_OPEN });
  const ownerCtx = await resolveOrgContext({ userId: A.owner.userId, organizationId: orgA });
  centru = (await createLocation(ownerCtx, { name: 'Centru' }, quota)).id;
  nord = (await createLocation(ownerCtx, { name: 'Nord' }, quota)).id;
  const staff = (await listStaff({ sessionToken: A.owner.token })).members;
  staffOwner = staff.find((m) => m.userId === A.owner.userId)!.id;
  staffAdmin = staff.find((m) => m.userId === A.admin.userId)!.id;
  const staffMember = staff.find((m) => m.userId === A.member.userId)!.id;
  svc = (
    await createService({
      sessionToken: A.owner.token,
      name: 'Tuns',
      durationMinutes: 30,
      priceMinor: 10000,
    } as never)
  ).id;
  await updateStaffMember({
    sessionToken: A.owner.token,
    staffMemberId: staffOwner,
    locationId: centru,
  });
  await updateStaffMember({
    sessionToken: A.owner.token,
    staffMemberId: staffAdmin,
    locationId: nord,
  });
  // the third member stays out of the way: Nord too, never online
  await updateStaffMember({
    sessionToken: A.owner.token,
    staffMemberId: staffMember,
    locationId: nord,
    bookableOnline: false,
  } as never);
});

afterAll(async () => {
  configureAccess({ entitlementProvider: { isEnabled: async () => true } });
  for (const table of [
    'closure',
    'location_hours',
    'location_schedule',
    'appointment_resource',
    'appointment_history',
    'appointment',
    'appointment_counter',
    'client',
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
  await runtimePool.end();
  await adminPool.end();
});

describe("B.10b — the location's own week", () => {
  it('„La fel ca programul afacerii” by default; its own week, then back', async () => {
    const before = await getLocationSchedule({ sessionToken: A.owner.token, locationId: nord });
    expect(before.ownHours).toBe(false);
    expect(before.days).toEqual(before.business);

    const saved = await setLocationSchedule({
      sessionToken: A.owner.token,
      locationId: nord,
      ownHours: true,
      days: NORD_NOON,
    });
    expect(saved).toMatchObject({ ownHours: true, days: NORD_NOON });
    expect(await listLocationSchedules({ sessionToken: A.owner.token })).toEqual([
      { locationId: nord, ownHours: true, days: NORD_NOON },
    ]);

    // Nord's member is cut to 12:00–14:00; Centru's keeps the business's 08:00–20:00
    const date = dayAhead(4);
    const nordTimes = await times(staffAdmin, date);
    expect(nordTimes[0]).toBe('12:00');
    expect(nordTimes.at(-1)).toBe('13:30');
    expect((await times(staffOwner, date))[0]).toBe('08:00');
    expect(await refusal(book(staffAdmin, localAt(date, '10:00')))).toBe('staff_unavailable');
    expect((await book(staffAdmin, localAt(date, '12:30'))).locationId).toBe(nord);

    // „Azi” on the public page follows the location's week
    const page = await getPublicBookingPage({ slug });
    expect(page.locations.find((l) => l.id === nord)!.today).toEqual({
      open: true,
      opensAt: '12:00',
      closesAt: '14:00',
    });
    expect(page.locations.find((l) => l.id === centru)!.today).toEqual({
      open: true,
      opensAt: '08:00',
      closesAt: '20:00',
    });

    // back to the business's week: the own week is kept for later
    const back = await setLocationSchedule({
      sessionToken: A.owner.token,
      locationId: nord,
      ownHours: false,
    });
    expect(back).toMatchObject({ ownHours: false, days: NORD_NOON });
    expect((await times(staffAdmin, date))[0]).toBe('08:00');
  });

  it('closing before opening is refused; the rights; T1', async () => {
    const bad = NORD_NOON.map((d) => (d.weekday === 2 ? { ...d, closesAtMin: 600 } : d));
    expect(
      await refusal(
        setLocationSchedule({
          sessionToken: A.owner.token,
          locationId: nord,
          ownHours: true,
          days: bad,
        }),
      ),
    ).toBe('days.2.hours:order');
    await expect(
      setLocationSchedule({ sessionToken: A.member.token, locationId: nord, ownHours: false }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(
      await refusal(getLocationSchedule({ sessionToken: B.owner.token, locationId: nord })),
    ).toBe('locationId:not_found');
  });
});

describe("B.10b — a member's own schedule inside the location's week (founder, 02.12)", () => {
  const oneDay = (weekday: number, startMin: number, endMin: number) =>
    [1, 2, 3, 4, 5, 6, 7].map((w) =>
      w === weekday
        ? { weekday: w, isWorking: true, intervals: [{ startMin, endMin }] }
        : { weekday: w, isWorking: false },
    );
  const setWeek = (staffMemberId: string, days: unknown) =>
    setStaffWeeklyHours({ sessionToken: A.owner.token, staffMemberId, days: days as never });
  const monday = (r: { weekly: Array<{ weekday: number; intervals: unknown }> }) =>
    r.weekly.find((d) => d.weekday === 1)!.intervals;

  it('the own week and a day are checked against the location; saving the location cuts them', async () => {
    await setLocationSchedule({
      sessionToken: A.owner.token,
      locationId: nord,
      ownHours: true,
      days: NORD_NOON,
    });
    // Nord opens at 12:00: 10:00 is before opening for its member, not for Centru's
    expect(await refusal(setWeek(staffAdmin, oneDay(1, 600, 780)))).toBe(
      'days.1.intervals:before_open',
    );
    expect(monday(await setWeek(staffAdmin, oneDay(1, 720, 840)))).toEqual([
      { startMin: 720, endMin: 840 },
    ]);
    expect(monday(await setWeek(staffOwner, oneDay(1, 480, 600)))).toEqual([
      { startMin: 480, endMin: 600 },
    ]);
    expect(
      await refusal(
        setStaffDayOverride({
          sessionToken: A.owner.token,
          staffMemberId: staffAdmin,
          date: dayAhead(6),
          isWorking: true,
          intervals: [{ startMin: 540, endMin: 660 }],
        }),
      ),
    ).toBe('day.intervals:before_open');

    // Nord now closes at 13:00 on Monday: its member is cut, in the same save
    const shorter = NORD_NOON.map((d) => (d.weekday === 1 ? { ...d, closesAtMin: 780 } : d));
    const saved = await setLocationSchedule({
      sessionToken: A.owner.token,
      locationId: nord,
      ownHours: true,
      days: shorter,
    });
    expect(saved.affected).toEqual([
      expect.objectContaining({ staffMemberId: staffAdmin, weekdays: [1] }),
    ]);
    const staffList = async () => (await listStaff({ sessionToken: A.owner.token })).members;
    const nordWeek = (await staffList()).find((m) => m.id === staffAdmin)!.week;
    expect(nordWeek.find((d) => d.weekday === 1)!.intervals).toEqual([
      { startMin: 720, endMin: 780 },
    ]);

    // the business's hours change: Centru's member is cut, Nord's (own week) is not
    const narrower = WEEK_OPEN.map((d) => ({ ...d, opensAtMin: 540 }));
    const cut = await setBusinessHours({ sessionToken: A.owner.token, days: narrower });
    expect(cut.affected.map((a) => a.staffMemberId)).toEqual([staffOwner]);
    await setBusinessHours({ sessionToken: A.owner.token, days: WEEK_OPEN });

    // back to the defaults for the tests that follow
    for (const id of [staffOwner, staffAdmin]) {
      await updateStaffMember({
        sessionToken: A.owner.token,
        staffMemberId: id,
        scheduleMode: 'business',
      } as never);
    }
    await setLocationSchedule({ sessionToken: A.owner.token, locationId: nord, ownHours: false });
  });
});

describe('B.10b — the days off (BookingClosures)', () => {
  it('a day off of the business: no free time, no booking (a member, „any”, a move), online neither', async () => {
    const day = dayAhead(5);
    const before = await book(staffOwner, localAt(day, '09:00'));
    const other = await book(staffOwner, localAt(dayAhead(6), '09:00'));
    expect(
      await countClosureAppointments({ sessionToken: A.owner.token, startsOn: day, endsOn: day }),
    ).toBe(1);

    const closure = await createClosure({
      sessionToken: A.owner.token,
      startsOn: day,
      endsOn: day,
      reason: '  Inventar   anual ',
    });
    expect(closure).toMatchObject({ locationId: null, days: 1, reason: 'Inventar anual' });

    // the appointment already there stays
    const kept = await adminQuery<{ status: string }>(
      `SELECT status FROM booking.appointment WHERE id = $1`,
      [before.id],
    );
    expect(kept[0]!.status).not.toBe('cancelled');

    expect(await times(staffOwner, day)).toEqual([]);
    expect(await times('any', day)).toEqual([]);
    expect(await refusal(book(staffOwner, localAt(day, '11:00')))).toBe('closed_day');
    expect(await refusal(book('any', localAt(day, '11:00'), { locationId: nord }))).toBe(
      'closed_day',
    );
    expect(
      await refusal(
        moveAppointment({
          sessionToken: A.owner.token,
          appointmentId: other.id,
          startsAt: iso(localAt(day, '15:00')),
        } as never),
      ),
    ).toBe('closed_day');

    // online: the page lists the day with its reason and offers nothing on it
    const page = await getPublicBookingPage({ slug });
    expect(page.closedDays).toContainEqual({ date: day, reason: 'Inventar anual' });
    const online = await getPublicFreeSlots({
      slug,
      serviceId: svc,
      staffMemberId: staffOwner,
      from: day,
      to: day,
    } as never);
    expect(online.days.flatMap((d) => d.slots)).toEqual([]);

    // removed: the day can be booked again
    await archiveClosure({ sessionToken: A.owner.token, closureId: closure.id });
    expect((await times(staffOwner, day)).length).toBeGreaterThan(0);
    expect((await book(staffOwner, localAt(day, '11:00'))).id).toBeTruthy();
  });

  it("a location's day off closes only that location", async () => {
    const day = dayAhead(7);
    const c = await createClosure({
      sessionToken: A.owner.token,
      startsOn: day,
      endsOn: day,
      locationId: centru,
    });
    expect(c).toMatchObject({ locationId: centru, reason: null });
    expect(await refusal(book(staffOwner, localAt(day, '10:00')))).toBe('closed_day');
    expect((await book(staffAdmin, localAt(day, '10:00'))).locationId).toBe(nord);
    expect(await refusal(book('any', localAt(day, '11:00'), { locationId: centru }))).toBe(
      'closed_day',
    );
    const page = await getPublicBookingPage({ slug });
    expect(page.locations.find((l) => l.id === centru)!.closedDays).toContainEqual({
      date: day,
      reason: null,
    });
    expect(page.locations.find((l) => l.id === nord)!.closedDays).toEqual([]);
    await archiveClosure({ sessionToken: A.owner.token, closureId: c.id });
  });

  it('the checks (order, reason, overlap), the lists, the edit', async () => {
    const d1 = dayAhead(20);
    const d3 = dayAhead(22);
    expect(
      await refusal(createClosure({ sessionToken: A.owner.token, startsOn: d3, endsOn: d1 })),
    ).toBe('endsOn:order');
    expect(
      await refusal(
        createClosure({
          sessionToken: A.owner.token,
          startsOn: d1,
          endsOn: d1,
          reason: 'x'.repeat(61),
        }),
      ),
    ).toBe('reason:too_long');
    const range = await createClosure({
      sessionToken: A.owner.token,
      startsOn: d1,
      endsOn: d3,
      reason: 'Sărbători',
    });
    expect(range.days).toBe(3);
    // the business's covers every location: a location's inside it overlaps, and the reverse
    expect(
      await refusal(
        createClosure({ sessionToken: A.owner.token, startsOn: d3, endsOn: d3, locationId: nord }),
      ),
    ).toBe('startsOn:overlap');
    const later = dayAhead(30);
    const nordDay = await createClosure({
      sessionToken: A.owner.token,
      startsOn: later,
      endsOn: later,
      locationId: nord,
    });
    // two locations do not overlap each other
    const centruDay = await createClosure({
      sessionToken: A.owner.token,
      startsOn: later,
      endsOn: later,
      locationId: centru,
    });
    expect(
      await refusal(createClosure({ sessionToken: A.owner.token, startsOn: later, endsOn: later })),
    ).toBe('startsOn:overlap');
    // an edit is not an overlap with itself
    const edited = await updateClosure({
      sessionToken: A.owner.token,
      closureId: range.id,
      startsOn: d1,
      endsOn: d1,
      reason: null,
    });
    expect(edited).toMatchObject({ startsOn: d1, endsOn: d1, days: 1, reason: null });

    // „Următoarele” (any member reads them), „Trecute”
    const upcoming = await listClosures({ sessionToken: A.member.token });
    expect(upcoming.map((x) => x.id)).toEqual([range.id, nordDay.id, centruDay.id]);
    expect(await listClosures({ sessionToken: A.owner.token, when: 'past' })).toEqual([]);

    for (const x of [range, nordDay, centruDay]) {
      await archiveClosure({ sessionToken: A.owner.token, closureId: x.id });
    }
    expect(await listClosures({ sessionToken: A.owner.token })).toEqual([]);
  });

  it('the rights, the audit and T1', async () => {
    const d = dayAhead(40);
    await expect(
      createClosure({ sessionToken: A.member.token, startsOn: d, endsOn: d }),
    ).rejects.toBeInstanceOf(Forbidden);
    const c = await createClosure({
      sessionToken: A.admin.token,
      startsOn: d,
      endsOn: d,
      reason: 'Renovare',
    });
    const audit = await adminQuery<{ action: string; metadata: Record<string, unknown> }>(
      `SELECT action, metadata FROM audit.audit_log
        WHERE organization_id = $1 AND metadata->>'closureId' = $2 ORDER BY created_at`,
      [A.org, c.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe('booking.settings_updated');
    expect(audit[0]!.metadata).toMatchObject({ closure: 'created', hasReason: true });
    expect(JSON.stringify(audit[0]!.metadata)).not.toContain('Renovare');

    // T1: another business does not see it, cannot remove it, cannot use A's location
    expect(await listClosures({ sessionToken: B.owner.token })).toEqual([]);
    await expect(
      archiveClosure({ sessionToken: B.owner.token, closureId: c.id }),
    ).rejects.toBeInstanceOf(ResourceNotFound);
    expect(
      await refusal(
        createClosure({ sessionToken: B.owner.token, startsOn: d, endsOn: d, locationId: centru }),
      ),
    ).toBe('locationId:not_found');
    // and RLS hides the row from another business's context
    const seen = await asBookingRw(B.org, async (client) =>
      (await client.query<{ id: string }>(`SELECT id FROM booking.closure`)).rows.map((r) => r.id),
    );
    expect(seen).not.toContain(c.id);
    await archiveClosure({ sessionToken: A.owner.token, closureId: c.id });
  });
});
