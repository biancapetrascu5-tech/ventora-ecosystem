import type { TenantContext } from '@ventora/access';
import { InvalidInput } from '@ventora/errors';
import { readNoteSettings } from './behavior';
import { withBookingTx } from './db';
import { hubOnly } from './actor';

/*
 * Lot B.7c — the list of clients (`/booking/clients`, design BookingClients S149). Decisions of the
 * founder (14.11): the contract is a server lot of the UI agent; the rule „a member sees only their
 * clients” is checked here, on the server, never by the screen.
 *
 *   who sees what   → the owner, the admins and the application manager ('all', with the note):
 *                     every client, the „Risc ridicat” note and the „Risc ridicat” / „Blocați”
 *                     filters; a member ('own'): only the clients they had or have an appointment
 *                     with (any state, the clients merged into one included) and the clients they
 *                     added themselves (PROPUS: „Client nou” stays for the member, S149), without the
 *                     note, the blocks or their filters; a support session: every client, no note
 *   the row         → name, phone, the last visit (the latest completed appointment), the next
 *                     appointment (the first one that still occupies, from now on), the visits
 *                     (completed appointments), the note („Risc ridicat”, B.7b) and „Blocat”
 *   the filters     → all, with upcoming appointments, high risk, blocked, no visit for 6 months (at
 *                     least one visit, the last one older than 6 months, nothing upcoming; PROPUS);
 *                     each with its count, the search applied
 *   sort / pages    → by the last visit (default, the most recent first), the name, the visits, the
 *                     next appointment; 20 a page
 * Merged (archived) and erased clients are not listed. The note never leaves EasyBook (B.7b).
 */

export const CLIENT_LIST_LIMITS = {
  pageSize: 20,
  queryMax: 120,
  inactiveMonths: 6,
} as const;

export const CLIENT_LIST_FILTERS = ['all', 'upcoming', 'high_risk', 'blocked', 'inactive'] as const;
export type ClientListFilter = (typeof CLIENT_LIST_FILTERS)[number];
export const CLIENT_LIST_SORTS = ['last_visit', 'name', 'visits', 'next'] as const;
export type ClientListSort = (typeof CLIENT_LIST_SORTS)[number];

/** 'all': owner, admin, application manager (with the note); 'own': a member; 'support'. */
export type ClientListScope = 'all' | 'own' | 'support';

export type ClientListRow = {
  id: string;
  name: string;
  phone: string | null;
  /** The latest completed appointment, or null („Încă nu a venit”). */
  lastVisitAt: Date | null;
  /** The first appointment that still occupies, from now on, or null („Nicio programare”). */
  nextAppointmentAt: Date | null;
  visits: number;
  /** „Risc ridicat” (B.7b); always false for a member and a support session. */
  highRisk: boolean;
  /** An open block; always false for a member and a support session. */
  blocked: boolean;
};

export type ClientList = {
  scope: ClientListScope;
  items: ClientListRow[];
  /** The rows of the chosen filter (for the pages). */
  total: number;
  page: number;
  pageSize: number;
  /** The count of each filter, the search applied; highRisk / blocked are null for 'own' / 'support'. */
  counts: {
    all: number;
    upcoming: number;
    highRisk: number | null;
    blocked: number | null;
    inactive: number;
  };
};

const OCCUPYING = `('awaiting_payment', 'unconfirmed', 'confirmed', 'in_progress')`;

const ORDER: Record<ClientListSort, Record<'asc' | 'desc', string>> = {
  last_visit: {
    desc: 'last_visit_at DESC NULLS LAST, name, id',
    asc: 'last_visit_at ASC NULLS LAST, name, id',
  },
  name: { asc: 'name, id', desc: 'name DESC, id DESC' },
  visits: { desc: 'visits DESC, name, id', asc: 'visits ASC, name, id' },
  next: {
    asc: 'next_at ASC NULLS LAST, name, id',
    desc: 'next_at DESC NULLS LAST, name, id',
  },
};

function oneOf<T extends string>(field: string, value: unknown, allowed: readonly T[], def: T): T {
  if (value === undefined || value === null) return def;
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new InvalidInput(field, 'invalid');
  }
  return value as T;
}

export async function listClientsInOrg(
  ctx: TenantContext,
  scope: ClientListScope,
  params: { query?: unknown; filter?: unknown; sort?: unknown; dir?: unknown; page?: unknown },
): Promise<ClientList> {
  hubOnly(ctx);
  const filter = oneOf('filter', params.filter, CLIENT_LIST_FILTERS, 'all');
  if (scope !== 'all' && (filter === 'high_risk' || filter === 'blocked')) {
    throw new InvalidInput('filter', 'not_allowed');
  }
  const sort = oneOf('sort', params.sort, CLIENT_LIST_SORTS, 'last_visit');
  const dir = oneOf(
    'dir',
    params.dir,
    ['asc', 'desc'] as const,
    sort === 'name' || sort === 'next' ? 'asc' : 'desc',
  );
  let page = 1;
  if (params.page !== undefined) {
    if (typeof params.page !== 'number' || !Number.isInteger(params.page) || params.page < 1) {
      throw new InvalidInput('page', 'invalid');
    }
    page = params.page;
  }
  let query = '';
  if (params.query !== undefined && params.query !== null) {
    if (typeof params.query !== 'string') throw new InvalidInput('query', 'invalid');
    query = params.query.trim();
    if (query.length > CLIENT_LIST_LIMITS.queryMax) throw new InvalidInput('query', 'too_long');
  }
  const like = query ? '%' + query.replace(/[\\%_]/g, (m) => '\\' + m) + '%' : null;
  const digits = query.replace(/[^0-9]/g, '');

  return withBookingTx(
    ctx.organizationId,
    async (client) => {
      const note = await readNoteSettings(client);
      const noteOn = scope === 'all' && note.enabled && note.since !== null;
      const base = `WITH listed AS (
           SELECT c.id, c.name, c.phone, c.created_by_user_id
             FROM booking.client c
            WHERE c.archived_at IS NULL AND c.erased_at IS NULL
              AND ($1::text IS NULL OR c.name ILIKE $1 OR c.email ILIKE $1
                   OR ($2 <> '' AND c.phone LIKE '%' || $2 || '%'))
         ),
         stats AS (
           SELECT l.id, l.name, l.phone,
                  max(a.starts_at) FILTER (WHERE a.status = 'completed') AS last_visit_at,
                  min(a.starts_at) FILTER (WHERE a.status IN ${OCCUPYING} AND a.starts_at > now())
                    AS next_at,
                  count(a.id) FILTER (WHERE a.status = 'completed')::int AS visits,
                  count(a.id) FILTER (
                    WHERE $5 AND a.status = 'no_show'
                      AND a.starts_at >= now() - make_interval(months => $6)
                      AND a.status_changed_at >= GREATEST(
                            $7::timestamptz,
                            COALESCE((SELECT max(r.removed_at) FROM booking.client_note_removal r
                                       WHERE r.client_id = l.id), '-infinity'::timestamptz))
                  )::int AS no_shows,
                  (l.created_by_user_id IS NOT DISTINCT FROM $3::uuid
                    OR COALESCE(bool_or(m.user_id = $3::uuid), false)) AS mine
             FROM listed l
             LEFT JOIN booking.client f ON f.id = l.id OR f.merged_into_client_id = l.id
             LEFT JOIN booking.appointment a ON a.client_id = f.id
             LEFT JOIN booking.staff_member m ON m.id = a.staff_member_id
            GROUP BY l.id, l.name, l.phone, l.created_by_user_id
         ),
         rows AS (
           SELECT s.*,
                  ($5 AND s.no_shows >= $8) AS high_risk,
                  ($4 = 'all' AND EXISTS (
                     SELECT 1 FROM booking.client_block b
                      WHERE b.client_id = s.id AND b.unblocked_at IS NULL)) AS blocked,
                  (s.next_at IS NOT NULL) AS upcoming,
                  (s.last_visit_at IS NOT NULL AND s.next_at IS NULL
                    AND s.last_visit_at < now() - make_interval(months => $9)) AS inactive
             FROM stats s
            WHERE $4 <> 'own' OR s.mine
         )`;
      const args = [
        like,
        digits.length >= 3 ? digits : '',
        ctx.userId,
        scope,
        noteOn,
        note.months,
        note.since ?? new Date(0),
        note.noShows,
        CLIENT_LIST_LIMITS.inactiveMonths,
      ];
      const counts = (
        await client.query<{
          n_all: number;
          n_upcoming: number;
          n_high_risk: number;
          n_blocked: number;
          n_inactive: number;
        }>(
          `${base}
           SELECT count(*)::int AS n_all,
                  count(*) FILTER (WHERE upcoming)::int AS n_upcoming,
                  count(*) FILTER (WHERE high_risk)::int AS n_high_risk,
                  count(*) FILTER (WHERE blocked)::int AS n_blocked,
                  count(*) FILTER (WHERE inactive)::int AS n_inactive
             FROM rows`,
          args,
        )
      ).rows[0]!;
      const { rows } = await client.query<{
        id: string;
        name: string;
        phone: string | null;
        last_visit_at: Date | null;
        next_at: Date | null;
        visits: number;
        high_risk: boolean;
        blocked: boolean;
      }>(
        `${base}
         SELECT id, name, phone, last_visit_at, next_at, visits, high_risk, blocked
           FROM rows
          WHERE CASE $10
                  WHEN 'upcoming' THEN upcoming
                  WHEN 'high_risk' THEN high_risk
                  WHEN 'blocked' THEN blocked
                  WHEN 'inactive' THEN inactive
                  ELSE true
                END
          ORDER BY ${ORDER[sort][dir]}
          LIMIT $11 OFFSET $12`,
        [...args, filter, CLIENT_LIST_LIMITS.pageSize, (page - 1) * CLIENT_LIST_LIMITS.pageSize],
      );
      const full = scope === 'all';
      const total = {
        all: counts.n_all,
        upcoming: counts.n_upcoming,
        high_risk: counts.n_high_risk,
        blocked: counts.n_blocked,
        inactive: counts.n_inactive,
      }[filter];
      return {
        scope,
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          phone: r.phone,
          lastVisitAt: r.last_visit_at,
          nextAppointmentAt: r.next_at,
          visits: r.visits,
          highRisk: full && r.high_risk,
          blocked: full && r.blocked,
        })),
        total,
        page,
        pageSize: CLIENT_LIST_LIMITS.pageSize,
        counts: {
          all: counts.n_all,
          upcoming: counts.n_upcoming,
          highRisk: full ? counts.n_high_risk : null,
          blocked: full ? counts.n_blocked : null,
          inactive: counts.n_inactive,
        },
      };
    },
    true,
  );
}
