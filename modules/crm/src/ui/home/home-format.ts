import type { IconName } from '@ventora/ui';

/* ClientDeskHome (S130, CR-UI.1b) — the data of the home page, as the platform reads it from the
   crm contracts (dates as strings: the business's local day, ISO instants), and the pure helpers
   of its texts. */

export type ActivityKindView = 'task' | 'call' | 'meeting' | 'email' | 'reminder';
export type SubjectRef = { type: 'contact' | 'company' | 'lead' | 'deal'; id: string };
export type Money = { currency: string; minor: number };

/** „Sarcini întârziate”: open, due before today. */
export type HomeTask = {
  id: string;
  kind: ActivityKindView;
  title: string;
  /** YYYY-MM-DD, the local day it was due. */
  dueOn: string;
  ownerName: string | null;
  subject: SubjectRef | null;
};

/** „Leaduri fără răspuns”: new, no note or activity for 24 hours. */
export type HomeLead = {
  id: string;
  name: string;
  request: string | null;
  /** The business's name of the source, or null for a built-in one (translated). */
  sourceLabel: string | null;
  sourceKey: string;
  createdAt: string;
  /** null: „neatribuit”. */
  ownerName: string | null;
  unassigned: boolean;
};

/** „Dealuri blocate”: open, no move for 14 days. */
export type HomeDeal = {
  id: string;
  title: string;
  value: Money;
  /** The business's name of the stage; null for a default one, named by its key. */
  stageName: string | null;
  stageKey: string | null;
  /** Whole days since the last move. */
  days: number;
  ownerName: string | null;
};

/** „Azi”: today's activities with a time. */
export type HomeAgendaItem = {
  id: string;
  /** HH:MM, the business's time. */
  time: string;
  kind: ActivityKindView;
  title: string;
  ownerName: string | null;
};

export type HomeData = {
  /** A member (no crm:admin): their own and the unassigned; the numbers only theirs. */
  member: boolean;
  /** No contact yet (S130 „Prima zi”). */
  first: boolean;
  /** For „Bună dimineața, {name}”. */
  firstName: string;
  /** The business's local day (YYYY-MM-DD) and time (HH:MM). */
  today: string;
  time: string;
  kpi: {
    /** Managers: contacts added this month and the month before. */
    newThisMonth: number | null;
    newLastMonth: number | null;
    /** Members: „Contactele mele”. */
    mine: number | null;
    leadsOpen: number;
    dealsOpen: number;
    dealsValue: Money[];
    late: number;
  };
  late: { items: HomeTask[]; total: number };
  leads: { items: HomeLead[]; total: number };
  /** null for a member (S130: the stuck deals are not on their page). */
  stuck: { items: HomeDeal[]; total: number } | null;
  agenda: HomeAgendaItem[];
};

/** At most this many rows in each list of „Au nevoie de tine” (S130 shows three). */
export const HOME_LIST_MAX = 3;

export const KIND_ICON: Record<ActivityKindView, IconName> = {
  task: 'calendar-check',
  call: 'phone',
  meeting: 'users',
  email: 'mail',
  reminder: 'bell',
};

const noon = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

/** Whole local days from `from` to `to` (both YYYY-MM-DD). */
export const daysBetween = (from: string, to: string) =>
  Math.round((noon(to) - noon(from)) / 86_400_000);

/** The greeting by the business's hour: morning before 12, day before 18, then evening. */
export function greetingKey(time: string): 'hello' | 'helloDay' | 'helloEvening' {
  const h = Number(time.slice(0, 2));
  return h < 12 ? 'hello' : h < 18 ? 'helloDay' : 'helloEvening';
}

/** „Marți, 10 noiembrie”: the weekday and the date, the first letter capitalised. */
export function longDay(iso: string, locale: string): string {
  const s = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(noon(iso)));
  return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
}

/** The month's name for a local day, and the one before it („noiembrie”, „octombrie”). */
export function monthNames(iso: string, locale: string): { now: string; before: string } {
  const f = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
  const [y, m] = iso.split('-').map(Number) as [number, number];
  return {
    now: f.format(new Date(Date.UTC(y, m - 1, 15))),
    before: f.format(new Date(Date.UTC(y, m - 2, 15))),
  };
}

/** „+12” / „−3” / „0”: the change against last month (S130 KPI). */
export function deltaText(now: number, before: number): string {
  const d = now - before;
  return d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '0';
}

/** „Trebuia ieri” or „Trebuia vineri, 6 nov.”: which text and the date part. */
export function dueParts(
  dueOn: string,
  today: string,
  locale: string,
): { kind: 'yesterday' } | { kind: 'date'; date: string } {
  if (daysBetween(dueOn, today) === 1) return { kind: 'yesterday' };
  const date = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(noon(dueOn)));
  return { kind: 'date', date };
}

/** „acum 30 de ore” under 48 hours, else „acum 2 zile”. */
export function agoParts(at: string, now: Date): { unit: 'hours' | 'days'; n: number } {
  const hours = Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / 3_600_000));
  return hours < 48 ? { unit: 'hours', n: hours } : { unit: 'days', n: Math.floor(hours / 24) };
}

/** „77.900 lei”: whole units, the currency as the business writes it (RON → lei). */
export function moneyText(m: Money, locale: string): string {
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    Math.round(m.minor / 100),
  );
  return m.currency === 'RON' ? `${n} lei` : `${n} ${m.currency}`;
}
