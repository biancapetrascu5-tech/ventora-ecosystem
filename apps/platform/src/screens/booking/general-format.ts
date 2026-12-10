import {
  WEEKDAYS,
  minToTime,
  timeToMin,
  type BehaviorRule,
  type BusinessDayData,
  type GeneralRules,
  type LocationDayForm,
} from '@ventora/booking/ui';

/* Decision 7, screen 9 — Setări › „General”: the form of the page and its checks before saving, as
   the server checks them (B.2 setBusinessHours: on an open day the closing after the opening, in
   steps of 5; B.4 setBookingSettings: bufferMin 0–120 in steps of 5). The server checks again. Also
   the week ↔ form conversion used by Setări › „Locații” (lot C). */

export type Week = Record<number, LocationDayForm>;

export type GeneralForm = {
  hours: Week;
  rules: GeneralRules;
  noShows: BehaviorRule['noShows'];
  months: BehaviorRule['months'];
};

export type GeneralErrors = { hours?: number[]; buffer?: boolean };

/** The saved week (getBusinessHours) as the rows of the form; a closed day keeps 09:00–18:00. */
export const weekToForm = (week: readonly BusinessDayData[]): Week =>
  Object.fromEntries(
    WEEKDAYS.map((w) => {
      const d = week.find((x) => x.weekday === w);
      const open = !!d?.isOpen && d.opensAtMin !== null && d.closesAtMin !== null;
      return [
        w,
        {
          on: open,
          from: open ? minToTime(d!.opensAtMin!) : '09:00',
          to: open ? minToTime(d!.closesAtMin!) : '18:00',
        },
      ];
    }),
  );

/** The rows of the form as the 7 days of setBusinessHours. */
export const formToWeek = (days: Week): BusinessDayData[] =>
  WEEKDAYS.map((w) => {
    const d = days[w]!;
    return d.on
      ? { weekday: w, isOpen: true, opensAtMin: timeToMin(d.from), closesAtMin: timeToMin(d.to) }
      : { weekday: w, isOpen: false, opensAtMin: null, closesAtMin: null };
  });

const minutes = (v: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** „10” → 10; null when it is not 0–120 in steps of 5. */
export function bufferOf(v: string): number | null {
  const t = v.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n <= 120 && n % 5 === 0 ? n : null;
}

export function checkGeneral(form: GeneralForm): GeneralErrors {
  const e: GeneralErrors = {};
  const bad = WEEKDAYS.filter((w) => {
    const d = form.hours[w]!;
    if (!d.on) return false;
    const a = minutes(d.from);
    const b = minutes(d.to);
    return a === null || b === null || b <= a;
  });
  if (bad.length) e.hours = [...bad];
  if (bufferOf(form.rules.buffer) === null) e.buffer = true;
  return e;
}

export const hasGeneralErrors = (e: GeneralErrors) => !!(e.buffer || (e.hours?.length ?? 0) > 0);

/** The hours changed (setBusinessHours is called only then: it cuts the members' hours). */
export const hoursChanged = (a: Week, b: Week) =>
  WEEKDAYS.some((w) => {
    const x = a[w]!;
    const y = b[w]!;
    return x.on !== y.on || (x.on && (x.from !== y.from || x.to !== y.to));
  });

export const rulesChanged = (a: GeneralForm, b: GeneralForm) =>
  a.rules.notice !== b.rules.notice ||
  a.rules.cancel !== b.rules.cancel ||
  a.rules.buffer.trim() !== b.rules.buffer.trim() ||
  a.rules.confirm !== b.rules.confirm;

export const ruleChanged = (a: GeneralForm, b: GeneralForm) =>
  a.noShows !== b.noShows || a.months !== b.months;

export const isGeneralDirty = (a: GeneralForm, b: GeneralForm) =>
  hoursChanged(a.hours, b.hours) || rulesChanged(a, b) || ruleChanged(a, b);
