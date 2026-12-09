'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  findFirstFreeSlot,
  getBusinessHours,
  getFreeSlots,
  listAppointments,
  listClosures,
  listLocationSchedules,
  listServices,
  listStaff,
  listTimeBlocks,
  type Appointment,
  type BusinessDay,
  type TimeBlock,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import {
  getOrganization,
  getOrganizationTimeZone,
  listLocations,
  resolveOrgContext,
} from '@ventora/organizations';
import { addDays, hhmm, instantsAround, localOf, weekdayOf } from './booking-time';
import { reportActionError } from './report-error';

/* Lot B.6a — EasyBook · Calendar (BookingCalendar). The business and the person come only from
   the session; every read goes through the booking contracts, which start with authorize()
   (booking:read, D-B4-6 = a: the whole team reads the calendar). The instants become local dates
   and „HH:MM” in the business's time zone (C.0) here, so the screen never depends on the browser's
   zone. The data reaches the screen without Date objects. */

export type CalendarStaffData = {
  id: string;
  name: string;
  role: string;
  /** B.10: the member's location; null = every location. */
  locationId: string | null;
};
/** BookingLocations S150 (screen 7, lot C): the calendar's location picker. */
export type CalendarLocationData = {
  id: string;
  name: string;
  address: string | null;
  /** Its own week, or null while „La fel ca programul afacerii”. */
  week: CalendarBusinessDay[] | null;
};
/** BookingClosures S150: the days off from today on (null location = the whole business). */
export type CalendarClosureData = {
  startsOn: string;
  endsOn: string;
  locationId: string | null;
  reason: string | null;
};
export type CalendarAppointmentData = {
  id: string;
  staffId: string;
  date: string;
  start: string;
  end: string;
  client: string;
  service: string;
  status: Appointment['status'];
};
export type CalendarBlockData = {
  id: string;
  staffId: string;
  date: string;
  start: string;
  end: string;
  reason: string | null;
};
export type CalendarBusinessDay = { weekday: number; open: { from: string; to: string } | null };
/** `staffIds`: who does the service (B.2b), in the team's order. */
export type CalendarServiceData = { id: string; name: string; minutes: number; staffIds: string[] };

export type CalendarRangeData = {
  /** The local days asked for, in order. */
  days: string[];
  appointments: CalendarAppointmentData[];
  blocks: CalendarBlockData[];
};

export type CalendarPageData = {
  staff: CalendarStaffData[];
  /** Two or more: the picker in the header (one or none: no picker). */
  locations: CalendarLocationData[];
  /** „Salon Aurora · Centru” in the picker. */
  businessName: string;
  closures: CalendarClosureData[];
  business: CalendarBusinessDay[];
  services: CalendarServiceData[];
  timeZone: string;
  /** The business's today („YYYY-MM-DD”) and time now („HH:MM”). */
  today: string;
  now: string;
  /** The week of today (Monday first), already read. */
  week: CalendarRangeData;
};

export type CalendarPage =
  | { kind: 'ok'; data: CalendarPageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The days of a range, at most 7 (a week). */
function daysOf(from: string, to: string): string[] {
  if (!ISO.test(from) || !ISO.test(to) || to < from) throw new Error('invalid_range');
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 7; d = addDays(d, 1)) out.push(d);
  return out;
}

/** A local [start, end) cut into the local days it covers (a block can last several days). */
function perDay(
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
): { date: string; start: string; end: string }[] {
  const a = localOf(startsAt, timeZone);
  const b = localOf(endsAt, timeZone);
  if (a.date === b.date) return [{ date: a.date, start: a.time, end: b.time }];
  const out = [{ date: a.date, start: a.time, end: '24:00' }];
  for (let d = addDays(a.date, 1); d < b.date; d = addDays(d, 1)) {
    out.push({ date: d, start: '00:00', end: '24:00' });
  }
  if (b.time !== '00:00') out.push({ date: b.date, start: '00:00', end: b.time });
  return out;
}

async function readRange(
  token: string,
  timeZone: string,
  days: string[],
): Promise<CalendarRangeData> {
  const { from, to } = instantsAround(days[0] as string, days[days.length - 1] as string);
  const [list, blocks] = await Promise.all([
    listAppointments({ sessionToken: token, from, to, limit: 500 }),
    listTimeBlocks({ sessionToken: token, from, to }),
  ]);
  const wanted = new Set(days);
  const appointments: CalendarAppointmentData[] = [];
  for (const a of list.items) {
    const s = localOf(a.startsAt, timeZone);
    if (!wanted.has(s.date)) continue;
    const e = localOf(a.endsAt, timeZone);
    appointments.push({
      id: a.id,
      staffId: a.staffMemberId,
      date: s.date,
      start: s.time,
      end: e.date === s.date ? e.time : '24:00',
      client: a.clientName,
      service: a.serviceName,
      status: a.status,
    });
  }
  const out: CalendarBlockData[] = [];
  for (const b of blocks as TimeBlock[]) {
    if (b.archivedAt) continue;
    for (const piece of perDay(b.startsAt, b.endsAt, timeZone)) {
      if (!wanted.has(piece.date)) continue;
      out.push({
        id: `${b.id}:${piece.date}`,
        staffId: b.staffMemberId,
        reason: b.reason,
        ...piece,
      });
    }
  }
  return { days, appointments, blocks: out };
}

/** The page: who may open it (booking:read), the team, the business's week, today's week. */
export async function readCalendarPage(): Promise<CalendarPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let organizationId: string;
  let userId: string;
  try {
    const ctx = await authorize({
      sessionToken: token,
      applicationId: 'booking',
      permission: 'booking:read',
    });
    organizationId = ctx.organizationId;
    userId = ctx.userId;
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.calendar.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  const timeZone = await getOrganizationTimeZone({ organizationId });
  const here = localOf(new Date(), timeZone);
  const monday = addDays(here.date, 1 - weekdayOf(here.date));
  const [staff, business, services, week, locations, schedules, closures] = await Promise.all([
    listStaff({ sessionToken: token }),
    getBusinessHours({ sessionToken: token }),
    listServices({ sessionToken: token }),
    readRange(token, timeZone, daysOf(monday, addDays(monday, 6))),
    listLocations({ organizationId }),
    listLocationSchedules({ sessionToken: token }),
    listClosures({ sessionToken: token, when: 'upcoming' }),
  ]);
  const businessName =
    locations.length > 1
      ? (await getOrganization(await resolveOrgContext({ userId, organizationId }))).name
      : '';
  const weekOf = (days: BusinessDay[]): CalendarBusinessDay[] =>
    days.map((d) => ({
      weekday: d.weekday,
      open:
        d.isOpen && d.opensAtMin !== null && d.closesAtMin !== null
          ? { from: hhmm(d.opensAtMin), to: hhmm(d.closesAtMin) }
          : null,
    }));
  return {
    kind: 'ok',
    data: {
      staff: staff.members.map((m) => ({
        id: m.id,
        name: m.displayName,
        role: m.role,
        locationId: m.locationId,
      })),
      locations: locations.map((l) => {
        const own = schedules.find((x) => x.locationId === l.id && x.ownHours);
        return { id: l.id, name: l.name, address: l.address, week: own ? weekOf(own.days) : null };
      }),
      businessName,
      closures: closures.map((c) => ({
        startsOn: c.startsOn,
        endsOn: c.endsOn,
        locationId: c.locationId,
        reason: c.reason,
      })),
      business: weekOf(business),
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        minutes: s.durationMinutes,
        staffIds: s.doneBy.staffMemberIds,
      })),
      timeZone,
      today: here.date,
      now: here.time,
      week,
    },
  };
}

export type CalendarActionResult<T> = { ok: true; value: T } | { ok: false; error: 'failed' };

/** Another day or week: the appointments and blocked times of [from, to] (local days, ≤ 7). */
export async function readCalendarRange(
  from: string,
  to: string,
): Promise<CalendarActionResult<CalendarRangeData & { today: string; now: string }>> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'failed' };
  try {
    const ctx = await authorize({
      sessionToken: token,
      applicationId: 'booking',
      permission: 'booking:read',
    });
    const timeZone = await getOrganizationTimeZone({ organizationId: ctx.organizationId });
    const here = localOf(new Date(), timeZone);
    const range = await readRange(token, timeZone, daysOf(from, to));
    return { ok: true, value: { ...range, today: here.date, now: here.time } };
  } catch (err) {
    reportActionError('booking.calendar.range', err, { quietIfExpected: true });
    return { ok: false, error: 'failed' };
  }
}

export type FirstFreeData = {
  date: string;
  time: string;
  staffId: string;
  staffName: string;
  /** The members who do the service and have no free time that day (S: „Mara și Radu nu au loc joi”). */
  busyStaffIds: string[];
  /** The service's duration („Pentru Tratament facial (45 min)”). */
  minutes: number;
} | null;

/** „Primul loc liber”: the next free slot for a service, with anyone, from a local day on. */
export async function readFirstFree(
  serviceId: string,
  from?: string,
): Promise<CalendarActionResult<FirstFreeData>> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'failed' };
  try {
    const slot = await findFirstFreeSlot({
      sessionToken: token,
      serviceId,
      staffMemberId: 'any',
      from,
    });
    if (!slot) return { ok: true, value: null };
    const [day, services] = await Promise.all([
      getFreeSlots({
        sessionToken: token,
        serviceId,
        staffMemberId: 'any',
        from: slot.date,
        to: slot.date,
      }),
      listServices({ sessionToken: token }),
    ]);
    const free = new Set(
      day.days.flatMap((d) =>
        d.slots.flatMap((x) => (x.available ? (x.staffMemberIds ?? []) : [])),
      ),
    );
    const service = services.find((x) => x.id === serviceId);
    const doers = service?.doneBy.staffMemberIds ?? [];
    return {
      ok: true,
      value: {
        date: slot.date,
        time: slot.time,
        staffId: slot.staffMemberId,
        staffName: slot.staffDisplayName,
        busyStaffIds: doers.filter((id) => !free.has(id)),
        minutes: service?.durationMinutes ?? day.durationMinutes,
      },
    };
  } catch (err) {
    reportActionError('booking.calendar.firstFree', err, { quietIfExpected: true });
    return { ok: false, error: 'failed' };
  }
}
