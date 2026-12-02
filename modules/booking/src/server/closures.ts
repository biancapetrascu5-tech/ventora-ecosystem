import type { PoolClient } from 'pg';
import { AuditActions, appendAuditEventInTx, type AuditSqlExecutor } from '@ventora/audit';
import type { TenantContext } from '@ventora/access';
import { uuidv7 } from '@ventora/db-kit';
import { Conflict, InvalidInput, ResourceNotFound } from '@ventora/errors';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { withBookingTx } from './db';
import { hubOnly } from './actor';
import { bookingLocation } from './locations';
import { isUuid } from './validation';
import { cutMembersToWeek, type StaffCutToBusinessHours } from './staff';
import {
  DEFAULT_BUSINESS_WEEK,
  daysBetween,
  requireLocalDate,
  validateBusinessWeek,
  type BusinessDay,
} from './schedule';

/*
 * Lot B.10b — the location's week and the days off (BookingLocations S150, BookingClosures S150;
 * decisions of the founder, 02.12.2026).
 *
 *   the location's week → „La fel ca programul afacerii” (the default) or its own week, day by day
 *                         (the same shape and checks as the business's). A member of the location
 *                         is cut to it, like to the business's week (B.2): the free slots, the
 *                         bookings and „Azi: …” on the public page follow it
 *   the days off        → of the business („Toată afacerea”) or of one location: a range of local
 *                         dates with an optional reason (≤ 60 characters, shown to the clients).
 *                         Two ranges that cover the same place do not overlap. On a day off nothing
 *                         can be booked, online or from the Hub (Conflict('closed_day')); the
 *                         appointments already there stay (the screen warns with their count)
 *
 * Read with booking:read, changed with booking:settings (the contracts). The audit uses the
 * existing actions (booking.business_hours_updated, booking.settings_updated): no new audit code.
 */

export const CLOSURE_LIMITS = { reason: 60, days: 367 } as const;

// ── the location's week ─────────────────────────────────────────────────────────────────────

async function readBusinessDays(client: PoolClient): Promise<BusinessDay[]> {
  const { rows } = await client.query<{
    weekday: number;
    is_open: boolean;
    opens_at_min: number | null;
    closes_at_min: number | null;
  }>(
    `SELECT weekday, is_open, opens_at_min, closes_at_min FROM booking.business_hours ORDER BY weekday`,
  );
  if (rows.length === 0) return DEFAULT_BUSINESS_WEEK.map((d) => ({ ...d }));
  return rows.map(toDay);
}

const toDay = (r: {
  weekday: number;
  is_open: boolean;
  opens_at_min: number | null;
  closes_at_min: number | null;
}): BusinessDay => ({
  weekday: r.weekday,
  isOpen: r.is_open,
  opensAtMin: r.opens_at_min,
  closesAtMin: r.closes_at_min,
});

async function readOwnWeek(client: PoolClient, locationId: string): Promise<BusinessDay[] | null> {
  const { rows } = await client.query<{
    weekday: number;
    is_open: boolean;
    opens_at_min: number | null;
    closes_at_min: number | null;
  }>(
    `SELECT weekday, is_open, opens_at_min, closes_at_min FROM booking.location_hours
      WHERE location_id = $1 ORDER BY weekday`,
    [locationId],
  );
  return rows.length === 7 ? rows.map(toDay) : null;
}

async function ownHoursOn(client: PoolClient, locationId: string): Promise<boolean> {
  const { rows } = await client.query<{ own_hours: boolean }>(
    `SELECT own_hours FROM booking.location_schedule WHERE location_id = $1`,
    [locationId],
  );
  return rows[0]?.own_hours === true;
}

/**
 * The week a member of this location is cut to: the location's own week when „La fel ca programul
 * afacerii” is off, otherwise (and for a member of every location, null) the business's.
 */
export async function readScheduleWeek(
  client: PoolClient,
  locationId: string | null,
): Promise<BusinessDay[]> {
  if (locationId && (await ownHoursOn(client, locationId))) {
    const own = await readOwnWeek(client, locationId);
    if (own) return own;
  }
  return readBusinessDays(client);
}

export type LocationSchedule = {
  locationId: string;
  /** false = „La fel ca programul afacerii”. */
  ownHours: boolean;
  /** The location's own week (the business's copied when it has none yet). */
  days: BusinessDay[];
  /** The business's week, read only on the screen (Setări › General). */
  business: BusinessDay[];
};

/** After a save: the members of the location whose own week or exceptions were cut to it. */
export type LocationScheduleSaved = LocationSchedule & { affected: StaffCutToBusinessHours[] };

export async function getLocationScheduleInOrg(
  ctx: TenantContext,
  rawLocationId: unknown,
): Promise<LocationSchedule> {
  hubOnly(ctx);
  const locationId = await requireLocation(ctx, rawLocationId);
  return withBookingTx(
    ctx.organizationId,
    async (client) => {
      const business = await readBusinessDays(client);
      return {
        locationId,
        ownHours: await ownHoursOn(client, locationId),
        days: (await readOwnWeek(client, locationId)) ?? business.map((d) => ({ ...d })),
        business,
      };
    },
    true,
  );
}

/** The list „Locații”: which locations have their own week (the others follow the business's). */
export async function listLocationSchedulesInOrg(
  ctx: TenantContext,
): Promise<Array<{ locationId: string; ownHours: boolean; days: BusinessDay[] }>> {
  hubOnly(ctx);
  return withBookingTx(
    ctx.organizationId,
    async (client) => {
      const business = await readBusinessDays(client);
      const { rows } = await client.query<{ location_id: string; own_hours: boolean }>(
        `SELECT location_id, own_hours FROM booking.location_schedule`,
      );
      const out = [];
      for (const r of rows) {
        const own = r.own_hours ? await readOwnWeek(client, r.location_id) : null;
        out.push({
          locationId: r.location_id,
          ownHours: r.own_hours && own !== null,
          days: own ?? business,
        });
      }
      return out;
    },
    true,
  );
}

/**
 * „La fel ca programul afacerii” on (ownHours false: the own week is kept, unused) or off with the
 * location's 7 days (closing before opening → InvalidInput('days.<weekday>.hours', 'order')).
 */
export async function setLocationScheduleInOrg(
  ctx: TenantContext,
  rawLocationId: unknown,
  input: { ownHours: unknown; days?: unknown },
): Promise<LocationScheduleSaved> {
  hubOnly(ctx);
  const locationId = await requireLocation(ctx, rawLocationId);
  if (typeof input.ownHours !== 'boolean') throw new InvalidInput('ownHours', 'invalid');
  const own = input.ownHours;
  const week = own ? validateBusinessWeek(input.days) : null;
  const timeZone = await getOrganizationTimeZone(ctx);
  const affected = await withBookingTx(ctx.organizationId, async (client, exec) => {
    const before = await readScheduleWeek(client, locationId);
    await client.query(
      `INSERT INTO booking.location_schedule (organization_id, location_id, own_hours, updated_by_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organization_id, location_id) DO UPDATE
         SET own_hours = EXCLUDED.own_hours, updated_by_user_id = EXCLUDED.updated_by_user_id`,
      [ctx.organizationId, locationId, own, ctx.userId],
    );
    for (const d of week ?? []) {
      await client.query(
        `INSERT INTO booking.location_hours
           (organization_id, location_id, weekday, is_open, opens_at_min, closes_at_min, updated_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organization_id, location_id, weekday) DO UPDATE
           SET is_open = EXCLUDED.is_open, opens_at_min = EXCLUDED.opens_at_min,
               closes_at_min = EXCLUDED.closes_at_min,
               updated_by_user_id = EXCLUDED.updated_by_user_id`,
        [
          ctx.organizationId,
          locationId,
          d.weekday,
          d.isOpen,
          d.opensAtMin,
          d.closesAtMin,
          ctx.userId,
        ],
      );
    }
    await appendAuditEventInTx(exec, {
      category: 'booking',
      action: AuditActions.bookingBusinessHoursUpdated,
      outcome: 'success',
      actorType: 'user',
      actorId: ctx.userId,
      organizationId: ctx.organizationId,
      targetType: 'booking_business_hours',
      targetId: locationId,
      metadata: { locationId, ownHours: own },
    });
    // B.10b (founder, 02.12): the members of the location are cut to its week, like to the
    // business's (S124), in the same transaction
    const after = await readScheduleWeek(client, locationId);
    const changed = after
      .filter((d) => {
        const b = before.find((x) => x.weekday === d.weekday);
        return (
          !b ||
          b.isOpen !== d.isOpen ||
          b.opensAtMin !== d.opensAtMin ||
          b.closesAtMin !== d.closesAtMin
        );
      })
      .map((d) => d.weekday);
    return cutMembersToWeek(client, exec, ctx, timeZone, after, changed, locationId);
  });
  return { ...(await getLocationScheduleInOrg(ctx, locationId)), affected };
}

async function requireLocation(ctx: TenantContext, raw: unknown): Promise<string> {
  if (raw === null || raw === undefined) throw new InvalidInput('locationId', 'required');
  const id = await bookingLocation(ctx, raw);
  if (!id) throw new InvalidInput('locationId', 'required');
  return id;
}

// ── the days off ────────────────────────────────────────────────────────────────────────────

export type Closure = {
  id: string;
  /** null = „Toată afacerea”. */
  locationId: string | null;
  /** Local dates, inclusive. */
  startsOn: string;
  endsOn: string;
  days: number;
  reason: string | null;
};

const CLOSURE_COLUMNS = `id, location_id, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
  to_char(ends_on, 'YYYY-MM-DD') AS ends_on, reason`;

type ClosureRow = {
  id: string;
  location_id: string | null;
  starts_on: string;
  ends_on: string;
  reason: string | null;
};

const toClosure = (r: ClosureRow): Closure => ({
  id: r.id,
  locationId: r.location_id,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  days: daysBetween(r.starts_on, r.ends_on),
  reason: r.reason,
});

/**
 * The days off that apply to a booking at these places on the dates from `from` to `to`: the
 * business's and those of the given locations (null entries are skipped). date → reason.
 */
export async function readClosedDates(
  client: PoolClient,
  locationIds: ReadonlyArray<string | null>,
  from: string,
  to: string,
): Promise<Map<string, string | null>> {
  const ids = [...new Set(locationIds.filter((x): x is string => !!x))];
  const { rows } = await client.query<ClosureRow>(
    `SELECT ${CLOSURE_COLUMNS} FROM booking.closure
      WHERE archived_at IS NULL AND starts_on <= $2::date AND ends_on >= $1::date
        AND (location_id IS NULL OR location_id = ANY($3::uuid[]))
      ORDER BY location_id NULLS FIRST, starts_on`,
    [from, to, ids],
  );
  const out = new Map<string, string | null>();
  for (const r of rows) {
    for (
      let t = Math.max(Date.parse(r.starts_on + 'T00:00:00Z'), Date.parse(from + 'T00:00:00Z'));
      t <= Math.min(Date.parse(r.ends_on + 'T00:00:00Z'), Date.parse(to + 'T00:00:00Z'));
      t += 86_400_000
    ) {
      const d = new Date(t).toISOString().slice(0, 10);
      // the business's reason first (its rows come first); a location's only where none is set
      if (!out.has(d) || (out.get(d) === null && r.reason !== null)) out.set(d, r.reason);
    }
  }
  return out;
}

/**
 * S150: on a day off nothing can be booked (online, the calendar, „Programare nouă”, a move).
 * `date` is the local date of the booking; the places are its location and its member's.
 */
export async function requireOpenDay(
  client: PoolClient,
  date: string,
  locationIds: ReadonlyArray<string | null>,
): Promise<void> {
  const closed = await readClosedDates(client, locationIds, date, date);
  if (closed.has(date)) throw new Conflict('closed_day');
}

/** The same, for an instant: its local date in the business's zone. */
export async function requireOpenAt(
  client: PoolClient,
  timeZone: string,
  at: Date,
  locationIds: ReadonlyArray<string | null>,
): Promise<void> {
  const { rows } = await client.query<{ d: string }>(
    `SELECT to_char(($1::timestamptz AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS d`,
    [at, timeZone],
  );
  await requireOpenDay(client, rows[0]!.d, locationIds);
}

/** „Următoarele” (ending today or later, soonest first) or „Trecute” (the latest first). */
export async function listClosuresInOrg(
  ctx: TenantContext,
  params: { when?: unknown },
): Promise<Closure[]> {
  hubOnly(ctx);
  const when = params.when ?? 'upcoming';
  if (when !== 'upcoming' && when !== 'past') throw new InvalidInput('when', 'invalid');
  const timeZone = await getOrganizationTimeZone(ctx);
  return withBookingTx(
    ctx.organizationId,
    async (client) => {
      const { rows } = await client.query<ClosureRow>(
        `SELECT ${CLOSURE_COLUMNS} FROM booking.closure
          WHERE archived_at IS NULL
            AND ${when === 'upcoming' ? 'ends_on >=' : 'ends_on <'} (now() AT TIME ZONE $1)::date
          ORDER BY ${when === 'upcoming' ? 'starts_on, ends_on' : 'starts_on DESC, ends_on DESC'}, id`,
        [timeZone],
      );
      return rows.map(toClosure);
    },
    true,
  );
}

type ClosureFields = {
  startsOn: string;
  endsOn: string;
  locationId: string | null;
  reason: string | null;
};

async function validateClosure(
  ctx: TenantContext,
  input: { startsOn?: unknown; endsOn?: unknown; locationId?: unknown; reason?: unknown },
): Promise<ClosureFields> {
  const startsOn = requireLocalDate('startsOn', input.startsOn);
  const endsOn = requireLocalDate('endsOn', input.endsOn);
  if (endsOn < startsOn) throw new InvalidInput('endsOn', 'order');
  if (daysBetween(startsOn, endsOn) > CLOSURE_LIMITS.days) {
    throw new InvalidInput('endsOn', 'too_long');
  }
  const locationId =
    input.locationId === undefined || input.locationId === null
      ? null
      : await bookingLocation(ctx, input.locationId);
  let reason: string | null = null;
  if (input.reason !== undefined && input.reason !== null) {
    if (typeof input.reason !== 'string') throw new InvalidInput('reason', 'invalid');
    const r = input.reason.trim().replace(/\s+/g, ' ');
    if (r.length > CLOSURE_LIMITS.reason) throw new InvalidInput('reason', 'too_long');
    reason = r || null;
  }
  return { startsOn, endsOn, locationId, reason };
}

/** Two ranges that cover the same place overlap (the business's covers every location). */
async function requireNoOverlap(client: PoolClient, f: ClosureFields, except: string | null) {
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM booking.closure
      WHERE archived_at IS NULL AND ($4::uuid IS NULL OR id <> $4)
        AND starts_on <= $2::date AND ends_on >= $1::date
        AND (location_id IS NULL OR $3::uuid IS NULL OR location_id = $3)
      LIMIT 1`,
    [f.startsOn, f.endsOn, f.locationId, except],
  );
  if (rows[0]) throw new InvalidInput('startsOn', 'overlap');
}

function auditClosure(
  exec: AuditSqlExecutor,
  ctx: TenantContext,
  closureId: string,
  change: 'created' | 'updated' | 'archived',
  f: Pick<ClosureFields, 'startsOn' | 'endsOn' | 'locationId' | 'reason'>,
) {
  return appendAuditEventInTx(exec, {
    category: 'booking',
    action: AuditActions.bookingSettingsUpdated,
    outcome: 'success',
    actorType: 'user',
    actorId: ctx.userId,
    organizationId: ctx.organizationId,
    targetType: 'booking_settings',
    targetId: ctx.organizationId,
    metadata: {
      closure: change,
      closureId,
      startsOn: f.startsOn,
      endsOn: f.endsOn,
      locationId: f.locationId,
      hasReason: f.reason !== null,
    },
  });
}

/** Serializes the writes of one business's days off (the overlap check, then the write). */
async function lockClosures(client: PoolClient, organizationId: string) {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('booking.closure:' || $1))`, [
    organizationId,
  ]);
}

export async function createClosureInOrg(
  ctx: TenantContext,
  input: { startsOn?: unknown; endsOn?: unknown; locationId?: unknown; reason?: unknown },
): Promise<Closure> {
  hubOnly(ctx);
  const f = await validateClosure(ctx, input);
  return withBookingTx(ctx.organizationId, async (client, exec) => {
    await lockClosures(client, ctx.organizationId);
    await requireNoOverlap(client, f, null);
    const id = uuidv7();
    const { rows } = await client.query<ClosureRow>(
      `INSERT INTO booking.closure
         (id, organization_id, location_id, starts_on, ends_on, reason, created_by_user_id)
       VALUES ($1, $2, $3, $4::date, $5::date, $6, $7)
       RETURNING ${CLOSURE_COLUMNS}`,
      [id, ctx.organizationId, f.locationId, f.startsOn, f.endsOn, f.reason, ctx.userId],
    );
    await auditClosure(exec, ctx, id, 'created', f);
    return toClosure(rows[0]!);
  });
}

function requireClosureId(raw: unknown): string {
  if (!isUuid(raw)) throw new ResourceNotFound();
  return raw;
}

export async function updateClosureInOrg(
  ctx: TenantContext,
  rawId: unknown,
  input: { startsOn?: unknown; endsOn?: unknown; locationId?: unknown; reason?: unknown },
): Promise<Closure> {
  hubOnly(ctx);
  const id = requireClosureId(rawId);
  const f = await validateClosure(ctx, input);
  return withBookingTx(ctx.organizationId, async (client, exec) => {
    await lockClosures(client, ctx.organizationId);
    const { rows: found } = await client.query<{ id: string }>(
      `SELECT id FROM booking.closure WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
      [id],
    );
    if (!found[0]) throw new ResourceNotFound();
    await requireNoOverlap(client, f, id);
    const { rows } = await client.query<ClosureRow>(
      `UPDATE booking.closure
          SET location_id = $2, starts_on = $3::date, ends_on = $4::date, reason = $5
        WHERE id = $1
        RETURNING ${CLOSURE_COLUMNS}`,
      [id, f.locationId, f.startsOn, f.endsOn, f.reason],
    );
    await auditClosure(exec, ctx, id, 'updated', f);
    return toClosure(rows[0]!);
  });
}

/** „Șterge”: archived (no DELETE); the bookings it refused are not created afterwards. */
export async function archiveClosureInOrg(ctx: TenantContext, rawId: unknown): Promise<void> {
  hubOnly(ctx);
  const id = requireClosureId(rawId);
  await withBookingTx(ctx.organizationId, async (client, exec) => {
    const { rows } = await client.query<ClosureRow>(
      `UPDATE booking.closure SET archived_at = now(), archived_by_user_id = $2
        WHERE id = $1 AND archived_at IS NULL
        RETURNING ${CLOSURE_COLUMNS}`,
      [id, ctx.userId],
    );
    const r = rows[0];
    if (!r) throw new ResourceNotFound();
    await auditClosure(exec, ctx, id, 'archived', {
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      locationId: r.location_id,
      reason: r.reason,
    });
  });
}

/**
 * „Ai 3 programări în aceste zile”: the appointments that still occupy, on these local dates, at
 * this place (null = the whole business; a location also counts its members' appointments).
 */
export async function countClosureAppointmentsInOrg(
  ctx: TenantContext,
  input: { startsOn?: unknown; endsOn?: unknown; locationId?: unknown },
): Promise<number> {
  hubOnly(ctx);
  const startsOn = requireLocalDate('startsOn', input.startsOn);
  const endsOn = requireLocalDate('endsOn', input.endsOn);
  if (endsOn < startsOn) throw new InvalidInput('endsOn', 'order');
  const locationId =
    input.locationId === undefined || input.locationId === null
      ? null
      : await bookingLocation(ctx, input.locationId);
  const timeZone = await getOrganizationTimeZone(ctx);
  return withBookingTx(
    ctx.organizationId,
    async (client) => {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM booking.appointment a
           JOIN booking.staff_member m ON m.id = a.staff_member_id
          WHERE a.status IN ('awaiting_payment', 'unconfirmed', 'confirmed', 'in_progress')
            AND (a.starts_at AT TIME ZONE $3)::date BETWEEN $1::date AND $2::date
            AND ($4::uuid IS NULL OR a.location_id = $4 OR m.location_id = $4)`,
        [startsOn, endsOn, timeZone, locationId],
      );
      return rows[0]!.n;
    },
    true,
  );
}
