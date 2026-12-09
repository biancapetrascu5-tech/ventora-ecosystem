'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  archiveClosure,
  countClosureAppointments,
  createClosure,
  listClosures,
  updateClosure,
  type Closure,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import {
  getOrganization,
  getOrganizationTimeZone,
  listLocations,
  resolveOrgContext,
} from '@ventora/organizations';
import { reportActionError } from './report-error';

/* Screen 7, lot C — EasyBook · Setări › General › „Zile libere” (BookingClosures S150; decisions of
   the founder, 02.12.2026). The business and the person come only from the session; the page needs
   booking:settings, every write goes through the booking contract (B.10b), which refuses an end
   before the start (endsOn:order), an overlap with another day off of the same place
   (startsOn:overlap) and a reason over 60 characters. The appointments already there stay: the
   form only counts them („Ai 3 programări în aceste zile”). */

export type ClosureRowData = Pick<
  Closure,
  'id' | 'locationId' | 'startsOn' | 'endsOn' | 'days' | 'reason'
>;

export type ClosuresPageData = {
  /** The business's name („Salon Aurora · Turnișor”). */
  businessName: string;
  upcoming: ClosureRowData[];
  past: ClosureRowData[];
  locations: Array<{ id: string; name: string }>;
  /** The business's today („YYYY-MM-DD”): the DatePickers' ring and minimum. */
  today: string;
};

export type ClosuresPage =
  | { kind: 'ok'; data: ClosuresPageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const toRow = (c: Closure): ClosureRowData => ({
  id: c.id,
  locationId: c.locationId,
  startsOn: c.startsOn,
  endsOn: c.endsOn,
  days: c.days,
  reason: c.reason,
});

type Who = { userId: string; organizationId: string };

async function loadPage(token: string, who: Who): Promise<ClosuresPageData> {
  const { organizationId } = who;
  const [org, upcoming, past, locations, timeZone] = await Promise.all([
    resolveOrgContext(who).then(getOrganization),
    listClosures({ sessionToken: token, when: 'upcoming' }),
    listClosures({ sessionToken: token, when: 'past' }),
    listLocations({ organizationId }),
    getOrganizationTimeZone({ organizationId }),
  ]);
  return {
    businessName: org.name,
    upcoming: upcoming.map(toRow),
    past: past.map(toRow),
    locations: locations.map((l) => ({ id: l.id, name: l.name })),
    today: todayIn(timeZone),
  };
}

async function settingsOrg(token: string): Promise<Who> {
  const ctx = await authorize({
    sessionToken: token,
    applicationId: 'booking',
    permission: 'booking:settings',
  });
  return { userId: ctx.userId, organizationId: ctx.organizationId };
}

export async function readClosuresPage(): Promise<ClosuresPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let who: Who;
  try {
    who = await settingsOrg(token);
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.closures.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  return { kind: 'ok', data: await loadPage(token, who) };
}

export type ClosureInput = {
  /** Absent: „Zile libere noi”. */
  id?: string;
  startsOn: string;
  endsOn: string;
  /** null = „Toată afacerea”. */
  locationId: string | null;
  reason: string;
};

export type SaveClosureResult =
  | { ok: true; data: ClosuresPageData }
  | { ok: false; error: 'order' | 'overlap' | 'reason' | 'failed' };

export async function saveClosure(input: ClosureInput): Promise<SaveClosureResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'failed' };
  try {
    const who = await settingsOrg(token);
    const fields = {
      sessionToken: token,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      locationId: input.locationId,
      reason: input.reason.trim() || null,
    };
    if (input.id) await updateClosure({ ...fields, closureId: input.id });
    else await createClosure(fields);
    return { ok: true, data: await loadPage(token, who) };
  } catch (err) {
    const field = (err as { field?: string }).field ?? '';
    const message = (err as Error)?.message ?? '';
    if (codeOf(err) === 'INVALID_INPUT') {
      if (field === 'endsOn' && message === 'order') return { ok: false, error: 'order' };
      if (field === 'startsOn' && message === 'overlap') return { ok: false, error: 'overlap' };
      if (field === 'reason') return { ok: false, error: 'reason' };
    }
    reportActionError('booking.closures.save', err, { quietIfExpected: true });
    return { ok: false, error: 'failed' };
  }
}

export async function removeClosure(
  id: string,
): Promise<{ ok: true; data: ClosuresPageData } | { ok: false }> {
  const token = await sessionToken();
  if (!token) return { ok: false };
  try {
    const who = await settingsOrg(token);
    await archiveClosure({ sessionToken: token, closureId: id });
    return { ok: true, data: await loadPage(token, who) };
  } catch (err) {
    reportActionError('booking.closures.remove', err, { quietIfExpected: true });
    return { ok: false };
  }
}

/** „Ai 3 programări în aceste zile”: 0 when the dates are not a valid range yet. */
export async function countClosureConflicts(input: {
  startsOn: string;
  endsOn: string;
  locationId: string | null;
}): Promise<number> {
  const token = await sessionToken();
  if (!token || input.endsOn < input.startsOn) return 0;
  try {
    return await countClosureAppointments({ sessionToken: token, ...input });
  } catch (err) {
    reportActionError('booking.closures.count', err, { quietIfExpected: true });
    return 0;
  }
}
