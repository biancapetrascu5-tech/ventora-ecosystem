import { localOf } from './booking-time';

/* ClientDesk (CR-UI.1b): the business's calendar months as instants, so „Contacte noi în
   noiembrie” counts the month of the business's time zone (C.0), not the server's. Pure. */

/** The instant (ISO, UTC) of local midnight on `date` (YYYY-MM-DD) in `timeZone`. */
export function zonedMidnight(date: string, timeZone: string): string {
  const wall = Date.parse(`${date}T00:00:00Z`);
  let at = wall;
  // two passes settle the offset, also on a day whose offset changes (DST)
  for (let i = 0; i < 2; i += 1) {
    const l = localOf(new Date(at), timeZone);
    const seen = Date.parse(`${l.date}T${l.time}:00Z`);
    at -= seen - wall;
  }
  return new Date(at).toISOString();
}

/** The first day of the month of `date`, moved by `months` (YYYY-MM-01). */
export function monthStart(date: string, months = 0): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
}
