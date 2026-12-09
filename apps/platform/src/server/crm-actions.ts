'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize, listTeamMembers } from '@ventora/access';
import { getUsage } from '@ventora/commercial';
import { listAutomationRuns, listAutomations, setAutomation } from '@ventora/crm';
import {
  toAutomationItem,
  toAutomationRunItem,
  type AutomationCode,
  type AutomationItem,
  type AutomationRunItem,
  type AutomationRunResult,
  type Member,
} from '@ventora/crm/ui';
import { getSession } from '@ventora/identity';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { reportActionError } from './report-error';

/* Lot CR-UI.1 — ClientDesk in the Hub (/crm): the Spine data, and the first real page,
   Setări › Automatizări (CR.13b, S133). The business and the person come only from the session;
   every call goes through the crm contracts, which start with authorize(). The data reaches the
   screens without Date objects (ISO). Automations: crm:settings and the owner or admin role
   (decision 08.12.2026), checked again by the contracts. */

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

const allowed = (p: Promise<unknown>) =>
  p.then(
    () => true,
    () => false,
  );

export type CrmShellData = {
  /** „Setări” in the Spine only for crm:settings. */
  canSettings: boolean;
  /** „Contacte în abonament” (crm.contacts), when the plan has a limit. */
  usage: { used: number; limit: number } | null;
};

/** The ClientDesk Spine (Hub shell under /crm); null without the application. */
export async function readCrmShell(): Promise<CrmShellData | null> {
  const token = await sessionToken();
  if (!token) return null;
  try {
    const ctx = await authorize({ sessionToken: token, applicationId: 'crm' });
    const canSettings = await allowed(
      authorize({ sessionToken: token, applicationId: 'crm', permission: 'crm:settings' }),
    );
    const usage = (await getUsage({ organizationId: ctx.organizationId })).find(
      (q) => q.quotaKey === 'crm.contacts',
    );
    return {
      canSettings,
      usage: usage && usage.limit !== null ? { used: usage.used, limit: usage.limit } : null,
    };
  } catch (err) {
    reportActionError('crm.shell', err, { quietIfExpected: true });
    return null;
  }
}

export type CrmPage<T> =
  { kind: 'ok'; data: T } | { kind: 'signedOut' } | { kind: 'notEnabled' } | { kind: 'forbidden' };

/** Who may open a ClientDesk settings page: crm:settings, and owner or admin for automations. */
async function settingsGate(
  token: string,
  managersOnly: boolean,
): Promise<{ organizationId: string } | Exclude<CrmPage<never>, { kind: 'ok' }>> {
  try {
    const ctx = await authorize({
      sessionToken: token,
      applicationId: 'crm',
      permission: 'crm:settings',
    });
    if (managersOnly && ctx.role !== 'owner' && ctx.role !== 'admin') return { kind: 'forbidden' };
    return { organizationId: ctx.organizationId };
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('crm.settings.gate', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
}

export type AutomationsPageData = {
  automations: AutomationItem[];
  /** „Între cine se rotește”: the active members with access to ClientDesk. */
  members: Member[];
  timeZone: string;
};

/** Setări › Automatizări: the six automations, the members for the rotation, the time zone. */
export async function readCrmAutomationsPage(): Promise<CrmPage<AutomationsPageData>> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  const gate = await settingsGate(token, true);
  if ('kind' in gate) return gate;
  const [automations, team, timeZone] = await Promise.all([
    listAutomations({ sessionToken: token }),
    listTeamMembers({ sessionToken: token }),
    getOrganizationTimeZone({ organizationId: gate.organizationId }),
  ]);
  return {
    kind: 'ok',
    data: {
      automations: automations.map(toAutomationItem),
      // applicationIds null: owner / admin, every application of the business
      members: team
        .filter((m) => m.status === 'active')
        .filter((m) => m.applicationIds === null || m.applicationIds.includes('crm'))
        .map((m) => ({ id: m.userId, name: m.name })),
      timeZone,
    },
  };
}

export type CrmActionError = 'members' | 'forbidden' | 'failed' | `invalid:${string}`;
export type CrmActionResult<T> = { ok: true; value: T } | { ok: false; error: CrmActionError };

async function run<T>(
  action: string,
  fn: (token: string) => Promise<T>,
): Promise<CrmActionResult<T>> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'forbidden' };
  try {
    return { ok: true, value: await fn(token) };
  } catch (err) {
    reportActionError(action, err, { quietIfExpected: true });
    const code = codeOf(err);
    if (code === 'INVALID_INPUT') {
      const field = (err as { field?: string }).field ?? '';
      return { ok: false, error: field === 'settings.memberIds' ? 'members' : `invalid:${field}` };
    }
    if (code === 'FORBIDDEN' || code === 'APP_NOT_ENABLED' || code === 'NOT_AUTHENTICATED') {
      return { ok: false, error: 'forbidden' };
    }
    return { ok: false, error: 'failed' };
  }
}

/** On / off and the simple settings of one automation (from now on, not backwards). */
export async function saveCrmAutomation(
  code: AutomationCode,
  enabled: boolean,
  settings?: { memberIds?: string[]; hours?: number; days?: number; followUpDays?: number },
): Promise<CrmActionResult<AutomationItem>> {
  return run('crm.automation.save', async (token) =>
    toAutomationItem(await setAutomation({ sessionToken: token, code, enabled, settings })),
  );
}

/** „Istoricul rulărilor”: one page (50), by automation and result; `before` = the next cursor. */
export async function readCrmAutomationRuns(filter: {
  code: AutomationCode | null;
  result: AutomationRunResult | null;
  before: string | null;
}): Promise<CrmActionResult<{ runs: AutomationRunItem[]; next: string | null }>> {
  return run('crm.automation.runs', async (token) => {
    const page = await listAutomationRuns({
      sessionToken: token,
      code: filter.code,
      result: filter.result,
      before: filter.before,
    });
    return { runs: page.runs.map(toAutomationRunItem), next: page.next };
  });
}

export type RunsPageData = {
  automations: AutomationItem[];
  runs: AutomationRunItem[];
  next: string | null;
  filter: { code: AutomationCode | 'all'; result: AutomationRunResult | 'all' };
  timeZone: string;
};

/** „Istoricul rulărilor”: the first page, filtered by the automation of the link (`?code=`). */
export async function readCrmAutomationRunsPage(
  code: AutomationCode | null,
): Promise<CrmPage<RunsPageData>> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  const gate = await settingsGate(token, true);
  if ('kind' in gate) return gate;
  const [automations, page, timeZone] = await Promise.all([
    listAutomations({ sessionToken: token }),
    listAutomationRuns({ sessionToken: token, code }),
    getOrganizationTimeZone({ organizationId: gate.organizationId }),
  ]);
  return {
    kind: 'ok',
    data: {
      automations: automations.map(toAutomationItem),
      runs: page.runs.map(toAutomationRunItem),
      next: page.next,
      filter: { code: code ?? 'all', result: 'all' },
      timeZone,
    },
  };
}
