'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize } from '@ventora/access';
import {
  getBehaviorNoteSettings,
  getBookingSettings,
  getDepositSettings,
  getService,
  getStripeConnection,
  listBlockedClients,
  listFormQuestions,
  listServices,
  listStaff,
  setBookingSettings,
  setDepositSettings,
  updateService,
  ONLINE_SETTINGS_LIMITS,
} from '@ventora/booking';
import { getSession } from '@ventora/identity';
import {
  getOrganization,
  getOrganizationTimeZone,
  resolveOrgContext,
} from '@ventora/organizations';
import { reportActionError } from './report-error';

/* Decision 7, screen 8 — EasyBook · Setări › „Rezervări online” (BookingOnlineSettings, S146). The
   business and the person come only from the session; every call goes through the booking
   contracts, which start with authorize(). Reading needs booking:read (a member sees the page read
   only, S146 frame 4); saving needs booking:settings. What the page saves is applied by the server
   (B.11d): the page off refuses new online bookings, the client moves / cancels until the cutoff,
   the message shows on the confirmation. */

export type OnlineServiceData = {
  id: string;
  name: string;
  /** 'all' (Toată echipa), 'none' (nobody: hidden online), or the members' names. */
  who: string;
  on: boolean;
};

export type OnlinePageData = {
  canSettings: boolean;
  enabled: boolean;
  /** ISO moment the page was turned off; null when on. */
  offSince: string | null;
  timeZone: string;
  /** E.164, or null when the business has none. */
  phone: string | null;
  slug: string;
  /** The host of the application (app.ventora-hub.com), for the link shown. */
  host: string;
  services: OnlineServiceData[];
  manageCutoffHours: number;
  freeCancelHours: number;
  afterBookingMessage: string;
  /** Active booking questions and the services they apply to. */
  questions: { n: number; m: number };
  blocked: number;
  /** The behavior note is on (else „Nota de comportament e oprită”). */
  behaviorNote: boolean;
  /** Stripe can take deposits; null when unknown (no booking:settings). */
  stripeReady: boolean | null;
  deposit: OnlineDepositData | null;
};

/** „Avansul și garanția” (B.22b), read from „Plăți și avans”; null without booking:settings. */
export type OnlineDepositData = {
  enabled: boolean;
  kind: 'fixed' | 'percent';
  amountMinor: number | null;
  percent: number | null;
  /** 'all': every service; 'chosen': only `services` (the active ones, by name). */
  scope: 'all' | 'chosen';
  services: string[];
  currency: 'RON' | 'EUR';
  /** „Avans obligatoriu pentru «Risc ridicat»”. */
  highRisk: boolean;
};

export type OnlinePage =
  | { kind: 'ok'; data: OnlinePageData }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

export type OnlineSave = {
  enabled: boolean;
  manageCutoffHours: number;
  afterBookingMessage: string;
  /** Only the services whose „Online” changed. */
  services: { id: string; on: boolean }[];
  /** „Avans obligatoriu pentru «Risc ridicat»”, only when it changed. */
  highRisk?: boolean;
};

export type OnlineSaveError = 'cutoff' | 'message' | 'forbidden' | 'failed';
export type OnlineSaveResult =
  { ok: true; data: OnlinePageData } | { ok: false; error: OnlineSaveError };

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

async function load(
  token: string,
  organizationId: string,
  userId: string,
): Promise<OnlinePageData> {
  const canSettings = await authorize({
    sessionToken: token,
    applicationId: 'booking',
    permission: 'booking:settings',
  }).then(
    () => true,
    () => false,
  );
  const [settings, services, staff, org, timeZone, blocked, questions, note, stripe, deposit] =
    await Promise.all([
      getBookingSettings({ sessionToken: token }),
      listServices({ sessionToken: token }),
      listStaff({ sessionToken: token }),
      resolveOrgContext({ organizationId, userId }).then(getOrganization),
      getOrganizationTimeZone({ organizationId }),
      listBlockedClients({ sessionToken: token }),
      listFormQuestions({ sessionToken: token }),
      getBehaviorNoteSettings({ sessionToken: token }),
      canSettings
        ? getStripeConnection({ sessionToken: token }).catch(() => null)
        : Promise.resolve(null),
      canSettings ? getDepositSettings({ sessionToken: token }) : Promise.resolve(null),
    ]);
  const names = new Map(staff.members.map((m) => [m.id, m.displayName]));
  const active = services.filter((x) => !x.archivedAt);
  const activeIds = new Set(active.map((x) => x.id));
  const asked = questions.filter((q) => !q.archivedAt);
  const covered = asked.some((q) => q.serviceIds === null)
    ? activeIds.size
    : new Set(asked.flatMap((q) => q.serviceIds ?? []).filter((id) => activeIds.has(id))).size;
  const host = (await headers()).get('host') ?? 'app.ventora-hub.com';
  return {
    canSettings,
    enabled: settings.onlineOffSince === null,
    offSince: settings.onlineOffSince ? settings.onlineOffSince.toISOString() : null,
    timeZone,
    phone: (org as { phone?: string | null }).phone ?? null,
    slug: (org as { slug: string }).slug,
    host,
    services: active.map((x) => ({
      id: x.id,
      name: x.name,
      who: x.doneBy.allStaff
        ? 'all'
        : x.doneBy.staffMemberIds.length === 0
          ? 'none'
          : x.doneBy.staffMemberIds
              .map((id) => names.get(id) ?? '')
              .filter(Boolean)
              .join(', '),
      on: x.bookableOnline,
    })),
    manageCutoffHours: settings.manageCutoffHours,
    freeCancelHours: settings.freeCancelHours,
    afterBookingMessage: settings.afterBookingMessage ?? '',
    questions: { n: asked.length, m: covered },
    blocked: blocked.length,
    behaviorNote: note.enabled,
    stripeReady: stripe ? stripe.canTakeDeposits : null,
    deposit: deposit
      ? {
          enabled: deposit.enabled,
          kind: deposit.kind,
          amountMinor: deposit.amountMinor,
          percent: deposit.percent,
          scope: deposit.scope,
          services: active.filter((x) => deposit.serviceIds.includes(x.id)).map((x) => x.name),
          currency: deposit.currency,
          highRisk: deposit.highRisk,
        }
      : null,
  };
}

export async function readOnlinePage(): Promise<OnlinePage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let ctx: { organizationId: string; userId: string };
  try {
    ctx = await authorize({
      sessionToken: token,
      applicationId: 'booking',
      permission: 'booking:read',
    });
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('booking.online.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  return { kind: 'ok', data: await load(token, ctx.organizationId, ctx.userId) };
}

/**
 * „Salvează schimbările”: the settings (B.11d) in one call, then each service whose „Online”
 * changed (the service is written again with its own values and the new flag). A failure on a
 * service leaves the settings saved; the page reads everything again.
 */
export async function saveOnlineSettings(input: OnlineSave): Promise<OnlineSaveResult> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  const { min, max } = ONLINE_SETTINGS_LIMITS.manageCutoffHours;
  if (
    !Number.isInteger(input.manageCutoffHours) ||
    input.manageCutoffHours < min ||
    input.manageCutoffHours > max
  )
    return { ok: false, error: 'cutoff' };
  if ([...input.afterBookingMessage].length > ONLINE_SETTINGS_LIMITS.afterBookingMessageMax)
    return { ok: false, error: 'message' };
  try {
    const ctx = await authorize({
      sessionToken: token,
      applicationId: 'booking',
      permission: 'booking:settings',
    });
    await setBookingSettings({
      sessionToken: token,
      onlineEnabled: input.enabled,
      manageCutoffHours: input.manageCutoffHours,
      afterBookingMessage:
        input.afterBookingMessage.trim() === '' ? null : input.afterBookingMessage,
    });
    if (input.highRisk !== undefined)
      await setDepositSettings({ sessionToken: token, highRisk: input.highRisk });
    for (const change of input.services) {
      const x = await getService({ sessionToken: token, serviceId: change.id });
      if (x.bookableOnline === change.on) continue;
      await updateService({
        sessionToken: token,
        serviceId: x.id,
        categoryId: x.categoryId,
        name: x.name,
        description: x.description,
        durationMinutes: x.durationMinutes,
        durationMaxMinutes: x.durationMaxMinutes,
        priceKind: x.priceKind,
        priceMinor: x.priceMinor,
        priceMaxMinor: x.priceMaxMinor,
        currency: x.currency,
        capacity: x.capacity,
        bookableOnline: change.on,
        sortOrder: x.sortOrder,
      });
    }
    return { ok: true, data: await load(token, ctx.organizationId, ctx.userId) };
  } catch (err) {
    reportActionError('booking.online.save', err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'INVALID_INPUT') {
      const field = (err as { field?: string }).field;
      if (field === 'manageCutoffHours') return { ok: false, error: 'cutoff' };
      if (field === 'afterBookingMessage') return { ok: false, error: 'message' };
    }
    if (code === 'FORBIDDEN' || code === 'NOT_AUTHENTICATED')
      return { ok: false, error: 'forbidden' };
    return { ok: false, error: 'failed' };
  }
}
