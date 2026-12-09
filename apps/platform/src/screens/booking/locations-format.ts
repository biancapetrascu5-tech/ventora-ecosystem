import type { LocationErrors, LocationForm } from '@ventora/booking/ui';

/* Screen 7, lot C — Setări › „Locații”: the editor's checks before saving, as the server checks them
   (core/organizations: a name, the phone in E.164 with its country prefix; booking B.10b: on every
   open day the closing after the opening). The server checks again. */

const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;

const minutes = (v: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** The client-side checks (the server checks again). */
export function checkLocation(form: LocationForm): LocationErrors {
  const e: LocationErrors = {};
  if (!form.name.trim()) e.name = true;
  if (!form.address.trim()) e.address = true;
  const phone = form.phone.replace(/[\s().-]/g, '');
  if (phone && !/^\+[1-9][0-9]{6,14}$/.test(phone)) e.phone = true;
  if (form.ownHours) {
    const bad = WEEK.filter((w) => {
      const d = form.days[w]!;
      if (!d.on) return false;
      const a = minutes(d.from);
      const b = minutes(d.to);
      return a === null || b === null || b <= a;
    });
    if (bad.length) e.hours = [...bad];
  }
  return e;
}

export const hasErrors = (e: LocationErrors) =>
  !!(e.name || e.address || e.phone || (e.hours?.length ?? 0) > 0);
