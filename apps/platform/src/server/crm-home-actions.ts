'use server';

import './access-config';
import { headers } from 'next/headers';
import { authorize, listTeamMembers } from '@ventora/access';
import {
  countLeads,
  getBoard,
  listActivities,
  listContacts,
  listDeals,
  listLeadSources,
  listLeads,
  listPipelines,
  setActivityDone,
} from '@ventora/crm';
import {
  HOME_LIST_MAX,
  daysBetween,
  type HomeData,
  type HomeTask,
  type Money,
} from '@ventora/crm/ui';
import { getSession } from '@ventora/identity';
import { getOrganizationTimeZone } from '@ventora/organizations';
import { addDays, localOf } from './booking-time';
import { monthStart, zonedMidnight } from './crm-time';
import { growthRole, readGrowthSlot, type GrowthSlotView } from './growth-slot';
import { reportActionError } from './report-error';

/* Lot CR-UI.1b — ClientDesk · Pagina principală (ClientDeskHome, S130), read only through the crm
   contracts (decision 09.12.2026; the added-date filter of listContacts was approved the same
   day). Each contract starts with authorize() and keeps a member to their own and the unassigned
   records (D-CRM-15); the numbers of a member are only theirs (S130). Times and days are the
   business's (C.0). `crm.home.aside` is read only for the owner and the admins, as EasyBook · Azi.
   The Spine badges (CR-UI.1b) come from the same reads. */

const codeOf = (err: unknown) => (err as { code?: string } | null)?.code;

async function sessionToken(): Promise<string | null> {
  const session = await getSession(await headers());
  return session?.token ?? null;
}

/** „Au nevoie de tine”: the deals with no move for 14 days (S130), the leads after 24 hours. */
const STUCK_DAYS = 14;
const NO_REPLY_DAYS = 1;
/** The lists are read up to the contracts' page (100); the counts say „100” beyond. */
const READ_MAX = 100;

export type CrmHomePage =
  | {
      kind: 'ok';
      data: { home: Omit<HomeData, 'firstName'>; growth: GrowthSlotView | null; role: string };
    }
  | { kind: 'signedOut' }
  | { kind: 'notEnabled' }
  | { kind: 'forbidden' };

const sumMoney = (into: Map<string, number>, value: Record<string, number>) => {
  for (const [currency, minor] of Object.entries(value))
    into.set(currency, (into.get(currency) ?? 0) + minor);
};

/** The home page of the person in the session. */
export async function readCrmHomePage(): Promise<CrmHomePage> {
  const token = await sessionToken();
  if (!token) return { kind: 'signedOut' };
  let ctx: Awaited<ReturnType<typeof authorize>>;
  try {
    ctx = await authorize({ sessionToken: token, applicationId: 'crm', permission: 'crm:read' });
  } catch (err) {
    const code = codeOf(err);
    if (code === 'APP_NOT_ENABLED') return { kind: 'notEnabled' };
    if (code === 'NOT_AUTHENTICATED') return { kind: 'signedOut' };
    reportActionError('crm.home.read', err, { quietIfExpected: true });
    return { kind: 'forbidden' };
  }
  const member = !(await authorize({
    sessionToken: token,
    applicationId: 'crm',
    permission: 'crm:admin',
  }).then(
    () => true,
    () => false,
  ));
  const timeZone = await getOrganizationTimeZone({ organizationId: ctx.organizationId });
  const now = new Date();
  const here = localOf(now, timeZone);
  const yesterday = addDays(here.date, -1);
  const thisMonth = zonedMidnight(monthStart(here.date), timeZone);
  const lastMonth = zonedMidnight(monthStart(here.date, -1), timeZone);
  const s = { sessionToken: token };
  const who = member ? 'mine' : 'team';

  const [
    total,
    newThis,
    newPrev,
    mine,
    leadCounts,
    pipelines,
    late,
    leads,
    stuck,
    agenda,
    sources,
    team,
    growth,
  ] = await Promise.all([
    listContacts({ ...s, limit: 1 }).then((r) => r.total),
    member ? null : listContacts({ ...s, createdFrom: thisMonth, limit: 1 }).then((r) => r.total),
    member
      ? null
      : listContacts({ ...s, createdFrom: lastMonth, createdBefore: thisMonth, limit: 1 }).then(
          (r) => r.total,
        ),
    member ? listContacts({ ...s, owner: 'me', limit: 1 }).then((r) => r.total) : null,
    countLeads(member ? { ...s, owner: 'me' } : s),
    listPipelines(s),
    listActivities({ ...s, who, status: 'open', to: yesterday, limit: READ_MAX }),
    listLeads({ ...s, state: 'new', idleDays: NO_REPLY_DAYS, limit: READ_MAX }),
    member
      ? null
      : listDeals({ ...s, status: 'open', who: 'team', stuckDays: STUCK_DAYS, limit: READ_MAX }),
    listActivities({
      ...s,
      who,
      status: 'open',
      from: here.date,
      to: here.date,
      timedOnly: true,
      limit: READ_MAX,
    }),
    listLeadSources(s),
    // the names of the owners: the team list is for the owner and the admins only
    listTeamMembers(s).catch(() => []),
    growthRole(ctx.role) !== 'member' ? readGrowthSlot(ctx, 'crm.home.aside') : null,
  ]);
  const boards = await Promise.all(pipelines.map((p) => getBoard({ ...s, pipelineId: p.id, who })));
  const names = new Map(team.map((m) => [m.userId, m.name]));
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  const stages = new Map(pipelines.flatMap((p) => p.stages.map((st) => [st.id, st])));
  const value = new Map<string, number>();
  for (const b of boards) sumMoney(value, b.open.value);
  const lateTasks: HomeTask[] = late
    .filter((a) => a.dueOn !== null && a.dueOn < here.date)
    .map((a) => ({
      id: a.id,
      kind: a.kind,
      title: a.title,
      dueOn: a.dueOn!,
      ownerName: nameOf(a.ownerUserId),
      subject: a.subjectType && a.subjectId ? { type: a.subjectType, id: a.subjectId } : null,
    }));
  const sourceOf = (key: string, id: string | null) => {
    const def =
      key === 'custom' ? sources.find((x) => x.id === id) : sources.find((x) => x.key === key);
    return def?.label ?? null;
  };

  const home: Omit<HomeData, 'firstName'> = {
    member,
    first: total === 0,
    today: here.date,
    time: here.time,
    kpi: {
      newThisMonth: newThis,
      newLastMonth: newPrev,
      mine,
      leadsOpen: leadCounts.open,
      dealsOpen: boards.reduce((n, b) => n + b.open.count, 0),
      dealsValue: [...value.entries()]
        .filter(([, minor]) => minor > 0)
        .map(([currency, minor]): Money => ({ currency, minor })),
      late: lateTasks.length,
    },
    late: { items: lateTasks.slice(0, HOME_LIST_MAX), total: lateTasks.length },
    leads: {
      items: leads.slice(0, HOME_LIST_MAX).map((l) => ({
        id: l.id,
        name: l.name,
        request: l.request,
        sourceKey: l.source,
        sourceLabel: sourceOf(l.source, l.sourceId),
        createdAt: l.createdAt.toISOString(),
        ownerName: nameOf(l.ownerUserId),
        unassigned: l.ownerUserId === null,
      })),
      total: leads.length,
    },
    stuck: stuck
      ? {
          items: stuck.slice(0, HOME_LIST_MAX).map((d) => {
            const st = stages.get(d.stageId);
            return {
              id: d.id,
              title: d.title,
              value: { currency: d.currency, minor: d.valueMinor },
              stageName: st?.name ?? null,
              stageKey: st?.key ?? null,
              days: daysBetween(localOf(d.lastMovedAt, timeZone).date, here.date),
              ownerName: nameOf(d.ownerUserId),
            };
          }),
          total: stuck.length,
        }
      : null,
    agenda: agenda
      .filter((a) => a.dueAt !== null)
      .map((a) => ({
        id: a.id,
        time: localOf(a.dueAt!, timeZone).time,
        kind: a.kind,
        title: a.title,
        ownerName: nameOf(a.ownerUserId),
      })),
  };
  return { kind: 'ok', data: { home, growth, role: ctx.role } };
}

/** „Gata” on an overdue task of the home page. */
export async function completeCrmTask(activityId: string): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  try {
    await setActivityDone({ sessionToken: token, activityId, done: true });
    return true;
  } catch (err) {
    reportActionError('crm.home.done', err, { quietIfExpected: true });
    return false;
  }
}

export type CrmBadges = { leads: number; activities: number };

/**
 * The Spine badges (ClientDeskHome CD_NAV): „Leaduri” = the leads with no reply after 24 hours,
 * „Activități” = the overdue ones of the person (all of the team for crm:admin), as on the home
 * page. null without the application.
 */
export async function readCrmBadges(): Promise<CrmBadges | null> {
  const token = await sessionToken();
  if (!token) return null;
  try {
    const ctx = await authorize({
      sessionToken: token,
      applicationId: 'crm',
      permission: 'crm:read',
    });
    const admin = await authorize({
      sessionToken: token,
      applicationId: 'crm',
      permission: 'crm:admin',
    }).then(
      () => true,
      () => false,
    );
    const timeZone = await getOrganizationTimeZone({ organizationId: ctx.organizationId });
    const yesterday = addDays(localOf(new Date(), timeZone).date, -1);
    const [leads, late] = await Promise.all([
      listLeads({ sessionToken: token, state: 'new', idleDays: NO_REPLY_DAYS, limit: READ_MAX }),
      listActivities({
        sessionToken: token,
        who: admin ? 'team' : 'mine',
        status: 'open',
        to: yesterday,
        limit: READ_MAX,
      }),
    ]);
    return { leads: leads.length, activities: late.filter((a) => a.dueOn !== null).length };
  } catch (err) {
    reportActionError('crm.badges', err, { quietIfExpected: true });
    return null;
  }
}
