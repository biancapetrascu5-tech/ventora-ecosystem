import type { PoolClient } from 'pg';
import { readClosedDates, readScheduleWeek } from './closures';

/* Lot B.11c — what the public pages show beyond the booking itself (decisions of the founder,
   14.11): the salon's phone („Sună la salon”, „Sunați la salon și vă găsim o oră: {phone}”, the
   manage page when it is too late or online changes are closed), today's hours at the choice of
   the salon (B.10, „Azi: 09:00–19:00” / „Închis azi”) and the client's e-mail, masked, on the
   confirmation. Nothing the client did not see already: the phone and the hours are the salon's
   public details; the e-mail is the one the client typed. */

/**
 * „Azi”: today's hours in the business's zone — of a location (its own week, or the business's;
 * B.10b) or of the business — closed on a day off (BookingClosures, with its reason if any).
 */
export type TodayHours =
  { open: false; reason?: string | null } | { open: true; opensAt: string; closesAt: string };

const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** ISO weekday (1 = Monday … 7 = Sunday) of `now` in the zone. */
function weekdayIn(timeZone: string, now: Date): number {
  const day = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day) + 1;
}

export async function todayHours(
  client: PoolClient,
  timeZone: string,
  now = new Date(),
  locationId: string | null = null,
): Promise<TodayHours> {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  const closed = await readClosedDates(client, [locationId], date, date);
  if (closed.has(date)) return { open: false, reason: closed.get(date) ?? null };
  const week = await readScheduleWeek(client, locationId);
  const d = week.find((x) => x.weekday === weekdayIn(timeZone, now));
  if (!d || !d.isOpen || d.opensAtMin === null || d.closesAtMin === null) return { open: false };
  return { open: true, opensAt: hhmm(d.opensAtMin), closesAt: hhmm(d.closesAtMin) };
}

/**
 * BookingClosures (S150): the days off of the next days, for the public page's calendar (disabled,
 * „Închis în această zi” with the reason). locationId null: the business's only.
 */
export async function closedDaysAhead(
  client: PoolClient,
  timeZone: string,
  days: number,
  locationId: string | null,
  now = new Date(),
): Promise<Array<{ date: string; reason: string | null }>> {
  const from = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  const to = new Date(Date.parse(from + 'T00:00:00Z') + (days - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const closed = await readClosedDates(client, [locationId], from, to);
  return [...closed.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, reason]) => ({ date, reason }));
}

/**
 * „V-am trimis un e-mail la …”: the first two characters of the name (one for a short name),
 * then ***, then the domain — cristina.dobre@gmail.com → cr***@gmail.com.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return '***';
  const name = email.slice(0, at);
  return `${name.slice(0, name.length > 2 ? 2 : 1)}***${email.slice(at)}`;
}
