/*
 * The dates of the booking integration tests, counted from today (Europe/Bucharest) instead of
 * written as fixed days. A fixed day that slips into the past breaks the tests that need a future
 * appointment (cancel, move, mark, the 62-day search, the package validity), so every test grid
 * starts on a Monday a week or two from today and keeps the weekdays of the original grid.
 */

const TZ = 'Europe/Bucharest';
const DAY_MS = 86_400_000;

/** Today in Bucharest, `YYYY-MM-DD`. */
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** `date` plus `days` calendar days (`YYYY-MM-DD`). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** `date` plus `months` calendar months, the day clamped to the end of the month. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Days from `a` to `b`. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The first Monday at least `minDays` days from today. */
export function mondayFrom(minDays = 7): string {
  const start = addDays(today(), minDays);
  return addDays(start, (8 - weekday(start)) % 7);
}

/** The offset of Bucharest at an instant, in minutes (120 in winter, 180 in summer). */
function offsetAt(ms: number): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
    .formatToParts(new Date(ms))
    .find((p) => p.type === 'timeZoneName')!.value; // „GMT+02:00”
  const m = /GMT([+-])(\d\d):(\d\d)/.exec(name)!;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** A local time in Bucharest as an ISO string with its offset, e.g. `…T09:00:00+02:00`. */
export function local(date: string, hhmm: string): string {
  const wall = Date.parse(`${date}T${hhmm}:00Z`);
  let off = offsetAt(wall - 120 * 60_000);
  off = offsetAt(wall - off * 60_000);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${date}T${hhmm}:00${sign}${hh}:${mm}`;
}

/** The same local time as a UTC instant (`toISOString()`). */
export function instant(date: string, hhmm: string): string {
  return new Date(local(date, hhmm)).toISOString();
}

/**
 * A test grid: `D(n)` is day n of a month-like grid whose day `mondayDay` is a Monday a week or
 * more from today (`D(n)` past the end of a month simply goes on into the next one), `at(n, hhmm)`
 * the local time on it, `iso(n, hhmm)` the UTC instant.
 */
export function grid(mondayDay: number, minDays = 7) {
  const monday = mondayFrom(minDays);
  const D = (day: number) => addDays(monday, day - mondayDay);
  return {
    D,
    at: (day: number, hhmm: string) => local(D(day), hhmm),
    iso: (day: number, hhmm: string) => instant(D(day), hhmm),
  };
}

/** The next change to summer time (the last Sunday of March) and back (the last Sunday of October). */
export function nextTimeChanges(): { spring: string; autumn: string } {
  const lastSunday = (y: number, month: number) => {
    const last = new Date(Date.UTC(y, month, 0)).toISOString().slice(0, 10);
    return addDays(last, -weekday(last));
  };
  const t = today();
  const y = Number(t.slice(0, 4));
  const pick = (month: number) =>
    lastSunday(y, month) > addDays(t, 7) ? lastSunday(y, month) : lastSunday(y + 1, month);
  return { spring: pick(3), autumn: pick(10) };
}
