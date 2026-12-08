import { authorize } from '@ventora/access';
import type { TenantContext } from '@ventora/access';
import {
  archiveClosureInOrg,
  countClosureAppointmentsInOrg,
  createClosureInOrg,
  getLocationScheduleInOrg,
  listClosuresInOrg,
  listLocationSchedulesInOrg,
  setLocationScheduleInOrg,
  updateClosureInOrg,
  type Closure,
  type LocationSchedule,
  type LocationScheduleSaved,
} from '../server/closures';
import type { BusinessDay } from '../server/schedule';

/*
 * Lot B.10b — the public contract of the location's week and of the days off (BookingLocations
 * S150, BookingClosures S150; decisions of the founder, 02.12.2026). Reading with booking:read,
 * changing with booking:settings (owner, admin, application_manager). The organization comes only
 * from the session; an id of another business answers ResourceNotFound / locationId:not_found (T1).
 * On a day off nothing can be booked (online, the calendar, „Programare nouă”, a move):
 * Conflict('closed_day').
 *
 * Errors: InvalidInput (locationId: required | not_found | time_zone_differs; ownHours; days.*;
 * startsOn / endsOn: required | invalid | order | too_long; startsOn: overlap; reason: invalid |
 * too_long; when); ResourceNotFound; Forbidden; AppNotEnabled.
 */

type Session = { sessionToken: string };

const read = (params: Session): Promise<TenantContext> =>
  authorize({
    sessionToken: params.sessionToken,
    applicationId: 'booking',
    permission: 'booking:read',
  });

const manage = (params: Session): Promise<TenantContext> =>
  authorize({
    sessionToken: params.sessionToken,
    applicationId: 'booking',
    permission: 'booking:settings',
  });

// ── the location's week ─────────────────────────────────────────────────────────────────────

export type LocationScheduleParams = Session & { locationId: string };
export type SetLocationScheduleParams = LocationScheduleParams & {
  /** false = „La fel ca programul afacerii”. */
  ownHours: boolean;
  /** The 7 days (required when ownHours is true). */
  days?: BusinessDay[];
};

export async function getLocationSchedule(
  params: LocationScheduleParams,
): Promise<LocationSchedule> {
  return getLocationScheduleInOrg(await read(params), params.locationId);
}

/** The list „Locații”: the locations with their own week (the others follow the business's). */
export async function listLocationSchedules(
  params: Session,
): Promise<Array<{ locationId: string; ownHours: boolean; days: BusinessDay[] }>> {
  return listLocationSchedulesInOrg(await read(params));
}

export async function setLocationSchedule(
  params: SetLocationScheduleParams,
): Promise<LocationScheduleSaved> {
  return setLocationScheduleInOrg(await manage(params), params.locationId, {
    ownHours: params.ownHours,
    days: params.days,
  });
}

// ── the days off ────────────────────────────────────────────────────────────────────────────

export type ClosureFields = {
  startsOn: string;
  /** Inclusive („Până la (inclusiv)”); the same date for one day. */
  endsOn: string;
  /** null = „Toată afacerea”. */
  locationId?: string | null;
  /** At most 60 characters; shown to the clients. */
  reason?: string | null;
};

export async function listClosures(
  params: Session & { when?: 'upcoming' | 'past' },
): Promise<Closure[]> {
  return listClosuresInOrg(await read(params), { when: params.when });
}

export async function createClosure(params: Session & ClosureFields): Promise<Closure> {
  return createClosureInOrg(await manage(params), params);
}

export async function updateClosure(
  params: Session & ClosureFields & { closureId: string },
): Promise<Closure> {
  return updateClosureInOrg(await manage(params), params.closureId, params);
}

/** „Șterge” (archived); the appointments of those days were never touched. */
export async function archiveClosure(params: Session & { closureId: string }): Promise<void> {
  return archiveClosureInOrg(await manage(params), params.closureId);
}

/** „Ai 3 programări în aceste zile”: the appointments that still occupy, on those dates and place. */
export async function countClosureAppointments(
  params: Session & { startsOn: string; endsOn: string; locationId?: string | null },
): Promise<number> {
  return countClosureAppointmentsInOrg(await read(params), params);
}
