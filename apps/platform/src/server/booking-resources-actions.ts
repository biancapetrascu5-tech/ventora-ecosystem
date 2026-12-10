'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  archiveResource,
  createResource,
  listResources,
  listServiceCategories,
  listServices,
  restoreResource,
  updateResource,
  type ResourceKind,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { reportActionError } from './report-error';

/* Screen 10 (Decision 7) — EasyBook · Setări › „Resurse” (BookingResources, S124; server B.3a).
   The business and the person come only from the session; every call goes through the booking
   contracts (booking:read to read, booking:settings to write). The page is only for
   booking:settings, as „Servicii”. The data reaches the screen without Date objects (ISO).
   The location of a resource (B.10) is not drawn in S124: a new one is for every location, an
   edit keeps it (NECESITĂ DESIGN, the report). */

export type ResourceRowData = {
  id: string;
  name: string;
  kind: ResourceKind;
  units: number;
  /** „Servicii care o cer”, in the catalog's order. */
  services: Array<{ id: string; name: string }>;
  archivedAt: string | null;
};

/** The services for „Servicii care o cer”, grouped by their categories (catalog order). */
export type ResourceServiceGroup = {
  /** null = „Fără categorie”. */
  categoryId: string | null;
  label: string | null;
  options: Array<{ id: string; name: string }>;
};

export type ResourcesPageData = {
  resources: ResourceRowData[];
  groups: ResourceServiceGroup[];
  timeZone: string;
};

export type ResourcesPage =
  | { kind: 'ok'; data: ResourcesPageData }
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

async function loadPage(token: string, organizationId: string): Promise<ResourcesPageData> {
  const [resources, services, categories, timeZone] = await Promise.all([
    listResources({ sessionToken: token, includeArchived: true }),
    listServices({ sessionToken: token }),
    listServiceCategories({ sessionToken: token }),
    getOrganizationTimeZone({ organizationId }),
  ]);
  const active = services.filter((s) => !s.archivedAt);
  const cats = categories.filter((c) => !c.archivedAt);
  const groups: ResourceServiceGroup[] = cats
    .map((c) => ({
      categoryId: c.id,
      label: c.name,
      options: active.filter((s) => s.categoryId === c.id).map((s) => ({ id: s.id, name: s.name })),
    }))
    .filter((g) => g.options.length > 0);
  const loose = active.filter((s) => !s.categoryId || !cats.some((c) => c.id === s.categoryId));
  if (loose.length)
    groups.push({
      categoryId: null,
      label: null,
      options: loose.map((s) => ({ id: s.id, name: s.name })),
    });
  return {
    timeZone,
    groups,
    resources: resources.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      units: r.units,
      services: r.services,
      archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
    })),
  };
}

export async function readResourcesPage(): Promise<ResourcesPage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let organizationId: string;
  try {
    ({ organizationId } = await settingsCtx(token));
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.resources.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  return { kind: 'ok', data: await loadPage(token, organizationId) };
}

export type SaveResourceInput = {
  /** Absent: „Resursă nouă”. */
  id?: string;
  name: string;
  kind: ResourceKind;
  units: number;
  serviceIds: string[];
};

export type ResourceError = 'name' | 'name_taken' | 'units' | 'archived' | 'forbidden' | 'failed';

export type ResourceResult =
  { ok: true; data: ResourcesPageData; name: string } | { ok: false; error: ResourceError };

function errorOf(scope: string, err: unknown): ResourceError {
  const code = codeOf(err);
  const message = (err as { message?: string } | null)?.message;
  const field = (err as { field?: string } | null)?.field ?? '';
  if (code === 'CONFLICT' && message === 'resource_name_taken') return 'name_taken';
  if (code === 'CONFLICT' && message === 'resource_archived') return 'archived';
  if (code === 'INVALID_INPUT' && field === 'name') return 'name';
  if (code === 'INVALID_INPUT' && field === 'units') return 'units';
  if (code === 'FORBIDDEN') return 'forbidden';
  reportActionError(scope, err, { quietIfExpected: true });
  return 'failed';
}

/** „Adaugă resursa” / „Salvează resursa”. */
export async function saveResource(input: SaveResourceInput): Promise<ResourceResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    const ctx = await settingsCtx(token);
    const fields = {
      sessionToken: token,
      name: input.name,
      kind: input.kind,
      units: input.units,
      serviceIds: input.serviceIds,
    };
    const saved = input.id
      ? await updateResource({ ...fields, resourceId: input.id })
      : await createResource(fields);
    return { ok: true, data: await loadPage(token, ctx.organizationId), name: saved.name };
  } catch (err) {
    return { ok: false, error: errorOf('booking.resources.save', err) };
  }
}

/** „Arhivează” (the Dialog) and „Restaurează”. */
export async function setResourceArchived(id: string, archived: boolean): Promise<ResourceResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    const ctx = await settingsCtx(token);
    const r = archived
      ? await archiveResource({ sessionToken: token, resourceId: id })
      : await restoreResource({ sessionToken: token, resourceId: id });
    return { ok: true, data: await loadPage(token, ctx.organizationId), name: r.name };
  } catch (err) {
    return { ok: false, error: errorOf('booking.resources.archive', err) };
  }
}
