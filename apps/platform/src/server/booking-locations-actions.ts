'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  getBusinessHours,
  listLocationSchedules,
  listStaff,
  setLocationSchedule,
  type BusinessDay,
} from '@ventora/booking';
import {
  commitQuota,
  freeStockQuota,
  registerOperationResolver,
  releaseQuota,
  reserveQuota,
} from '@ventora/commercial';
import { getSession } from '@ventora/identity';
import {
  createLocation,
  getOrganization,
  listLocations,
  locationQuotaResolver,
  LOCATIONS_QUOTA_KEY,
  resolveOrgContext,
  updateLocation,
  type LocationQuota,
} from '@ventora/organizations';
import { reportActionError } from './report-error';

/* Screen 7, lot C — EasyBook · Setări › „Locații” (BookingLocations S150; decisions of the founder,
   02.12.2026). The business and the person come only from the session. The list and the editor
   need booking:settings; the location itself (name, address, phone) is written through
   core/organizations (owner, admin; one unit of platform.locations for a new one), its week through
   the booking contract (B.10b: „La fel ca programul afacerii” or its own week; the members of the
   location are cut to it). */

registerOperationResolver(LOCATIONS_QUOTA_KEY, locationQuotaResolver);

const quota: LocationQuota = {
  reserve: reserveQuota,
  commit: commitQuota,
  release: releaseQuota,
  free: freeStockQuota,
};

export type LocationRowData = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  /** false = „La fel ca programul afacerii”. */
  ownHours: boolean;
  /** Its own week (the business's copied while it has none). */
  days: BusinessDay[];
  /** The members whose location it is. */
  team: number;
};

export type LocationsPageData = {
  /** The business's name („Salon Aurora · Turnișor”). */
  businessName: string;
  locations: LocationRowData[];
  business: BusinessDay[];
};

export type LocationsPage =
  | { kind: 'ok'; data: LocationsPageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

async function settingsCtx(token: string) {
  return authorize({
    sessionToken: token,
    applicationId: 'booking',
    permission: 'booking:settings',
  });
}

type Who = { userId: string; organizationId: string };

async function loadPage(token: string, who: Who): Promise<LocationsPageData> {
  const { organizationId } = who;
  const [org, locations, schedules, business, staff] = await Promise.all([
    resolveOrgContext(who).then(getOrganization),
    listLocations({ organizationId }),
    listLocationSchedules({ sessionToken: token }),
    getBusinessHours({ sessionToken: token }),
    listStaff({ sessionToken: token }),
  ]);
  return {
    businessName: org.name,
    business,
    locations: locations.map((l) => {
      const own = schedules.find((s) => s.locationId === l.id);
      return {
        id: l.id,
        name: l.name,
        address: l.address,
        phone: l.phone,
        ownHours: own?.ownHours === true,
        days: own?.days ?? business.map((d) => ({ ...d })),
        team: staff.members.filter((m) => m.locationId === l.id).length,
      };
    }),
  };
}

export async function readLocationsPage(): Promise<LocationsPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let who: Who;
  try {
    who = await settingsCtx(token);
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.locations.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  return { kind: 'ok', data: await loadPage(token, who) };
}

export type SaveLocationInput = {
  /** Absent: „Locație nouă”. */
  id?: string;
  name: string;
  address: string;
  /** Empty: none (the public page shows the business's). */
  phone: string;
  ownHours: boolean;
  days: BusinessDay[];
};

export type SaveLocationResult =
  | { ok: true; data: LocationsPageData; affected: number }
  | { ok: false; error: 'name' | 'phone' | 'hours' | 'limit' | 'forbidden' | 'failed' };

/** „Salvează”: the location (core/organizations), then its week (booking, B.10b). */
export async function saveLocation(input: SaveLocationInput): Promise<SaveLocationResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    const ctx = await settingsCtx(token);
    const org = await resolveOrgContext({ userId: ctx.userId, organizationId: ctx.organizationId });
    const fields = {
      name: input.name,
      address: input.address.trim() || null,
      phone: input.phone.trim() || null,
    };
    const location = input.id
      ? await updateLocation(org, input.id, fields)
      : await createLocation(org, fields, quota);
    const saved = await setLocationSchedule({
      sessionToken: token,
      locationId: location.id,
      ownHours: input.ownHours,
      days: input.ownHours ? input.days : undefined,
    });
    return {
      ok: true,
      data: await loadPage(token, ctx),
      affected: saved.affected.length,
    };
  } catch (err) {
    const code = codeOf(err);
    const field = (err as { field?: string }).field ?? '';
    if (code === 'INVALID_INPUT' && field === 'phone') return { ok: false, error: 'phone' };
    if (code === 'INVALID_INPUT' && field === 'name') return { ok: false, error: 'name' };
    if (code === 'INVALID_INPUT' && field.startsWith('days')) return { ok: false, error: 'hours' };
    if (code === 'QUOTA_EXCEEDED') return { ok: false, error: 'limit' };
    if (code === 'FORBIDDEN') return { ok: false, error: 'forbidden' };
    reportActionError('booking.locations.save', err, { quietIfExpected: true });
    return { ok: false, error: 'failed' };
  }
}
