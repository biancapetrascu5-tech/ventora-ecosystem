import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { configureAccess } from '@ventora/access';
import { Conflict, InvalidInput } from '@ventora/errors';
import {
  createContact,
  createDeal,
  createLead,
  getContact,
  getLead,
  listAutomationRuns,
  listAutomations,
  listSegments,
  runCrmAutomationJob,
  setAutomation,
  winDeal,
} from '../contract/index';
import { closeCrmPool } from '../server/db';

/*
 * Lot CR.13a on a real Postgres (design S133; D-WF-6; SQL approved 08.12.2026): the six
 * automations, owner + admin only, from now on (not backwards), the rotation in the lead's
 * transaction, „Câștigat” → tag + task, the jobs (no reply, stuck, inactive), idempotency, the run
 * history (keyset), RLS and the grants (no UPDATE / DELETE on the runs).
 */

const adminPool = new Pool({
  connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
  max: 2,
});

async function adminQuery<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await adminPool.query(sql, params)).rows as T[];
}

const uuid = () => crypto.randomUUID();
const orgs: string[] = [];
const founder = uuid();
let planId: string | null = null;
type Role = 'owner' | 'admin' | 'member';

async function createOrg() {
  const id = uuid();
  orgs.push(id);
  await adminQuery(
    `INSERT INTO organizations.organization (id, slug, name, created_via, updated_at)
     VALUES ($1::uuid, $2, $3, 'self_service', NOW())`,
    [id, `cr13-${id.slice(0, 8)}`, `CR13 ${id.slice(0, 8)}`],
  );
  return id;
}

async function person(organizationId: string, role: Role) {
  const userId = uuid();
  await adminQuery(
    `INSERT INTO identity.users (id, name, email, email_verified, two_factor_enabled, created_at, updated_at)
     VALUES ($1, $2, $3, true, $4, NOW(), NOW())`,
    [userId, `CR13 ${role}`, `cr13-${userId}@test.local`, role === 'owner'],
  );
  await adminQuery(
    `INSERT INTO organizations.membership (id, organization_id, user_id, role, status, updated_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'active', NOW())`,
    [uuid(), organizationId, userId, role],
  );
  await adminQuery(
    `INSERT INTO access.application_access (organization_id, user_id, application_id)
     VALUES ($1::uuid, $2::uuid, 'crm') ON CONFLICT DO NOTHING`,
    [organizationId, userId],
  );
  const token = uuid();
  await adminQuery(
    `INSERT INTO identity.sessions (id, user_id, token, expires_at, created_at, updated_at, active_organization_id)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour', NOW(), NOW(), $4::uuid)`,
    [uuid(), userId, token, organizationId],
  );
  return { userId, token };
}

async function subscribe(organizationId: string) {
  planId ??= (
    await adminQuery<{ id: string }>(
      `INSERT INTO commercial.plan (code, name, created_by_founder_id) VALUES ($1, 'CR13', $2) RETURNING id`,
      [`cr13-${uuid().slice(0, 8)}`, founder],
    )
  )[0]!.id;
  const [{ id }] = await adminQuery<{ id: string }>(
    `INSERT INTO commercial.plan_version (plan_id, version_number, created_by_founder_id)
     SELECT $1, COALESCE(max(version_number), 0) + 1, $2 FROM commercial.plan_version WHERE plan_id = $1
     RETURNING id`,
    [planId, founder],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_application (plan_version_id, application_id) VALUES ($1, 'crm')`,
    [id],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_quota (plan_version_id, quota_key, limit_value) VALUES ($1, 'crm.contacts', NULL), ($1, 'crm.pipelines', 2)`,
    [id],
  );
  await adminQuery(
    `INSERT INTO commercial.plan_version_price (plan_version_id, currency, kind, amount_minor) VALUES ($1, 'RON', 'month', 100)`,
    [id],
  );
  await adminQuery(
    `UPDATE commercial.plan_version SET published_at = now(), published_by_founder_id = $2 WHERE id = $1`,
    [id, founder],
  );
  await adminQuery(
    `INSERT INTO commercial.subscription
       (organization_id, plan_version_id, interval, currency, started_on, anchor_day, status, created_by_founder_id)
     VALUES ($1, $2, 'month', 'RON', CURRENT_DATE, EXTRACT(DAY FROM CURRENT_DATE), 'active', $3)`,
    [organizationId, id, founder],
  );
}

async function business() {
  const org = await createOrg();
  const owner = await person(org, 'owner');
  await subscribe(org);
  return { org, owner, t: owner.token };
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof InvalidInput) return `${err.field}:${err.message}`;
    if (err instanceof Conflict) return err.message;
    return (err as Error).constructor.name;
  }
  return 'ok';
}

const tasks = (org: string, subjectId: string) =>
  adminQuery<{ title: string; owner_user_id: string; due_on: string }>(
    `SELECT title, owner_user_id, to_char(due_on, 'YYYY-MM-DD') AS due_on FROM crm.activity
      WHERE organization_id = $1 AND subject_id = $2 AND kind = 'task' ORDER BY created_at`,
    [org, subjectId],
  );

const runs = (org: string) =>
  adminQuery<{ code: string; subject_id: string; result: string; reason: string | null }>(
    `SELECT code, subject_id, result, reason FROM crm.automation_run
      WHERE organization_id = $1 ORDER BY created_at, id`,
    [org],
  );

/** Moves the switch-on of an automation back, as if it had been on for a while. */
const enabledAgo = (org: string, code: string, interval: string) =>
  adminQuery(
    `UPDATE crm.automation_setting
        SET settings = settings || jsonb_build_object('enabledAt', to_jsonb(now() - $3::interval))
      WHERE organization_id = $1 AND code = $2`,
    [org, code, interval],
  );

beforeAll(() => {
  configureAccess({ entitlementProvider: { isEnabled: async () => true } });
});

afterAll(async () => {
  for (const table of [
    'activity',
    'note',
    'deal_stage_change',
    'deal',
    'stage',
    'pipeline',
    'loss_reason',
    'lead',
    'lead_source',
    'contact',
    'segment',
    'tag',
    'company',
    'settings',
    'automation_setting',
    'automation_run',
  ]) {
    await adminQuery(`DELETE FROM crm.${table} WHERE organization_id = ANY($1::uuid[])`, [orgs]);
  }
  await adminQuery(`DELETE FROM crm.outbox_events WHERE organization_id = ANY($1::uuid[])`, [orgs]);
  await adminQuery(
    `DELETE FROM access.application_access WHERE organization_id = ANY($1::uuid[])`,
    [orgs],
  );
  await adminQuery(`DELETE FROM organizations.organization WHERE id = ANY($1::uuid[])`, [orgs]);
  await closeCrmPool();
  await adminPool.end();
});

describe('CR.13a — the list and who switches them on', () => {
  it('six automations, all off; the site form cannot be switched on yet', async () => {
    const b = await business();
    const list = await listAutomations({ sessionToken: b.t });
    expect(list.map((a) => a.code)).toEqual([
      'lead_round_robin',
      'lead_no_reply',
      'deal_stuck',
      'deal_won',
      'client_inactive',
      'site_form',
    ]);
    expect(list.every((a) => !a.enabled && a.runs30d === 0 && a.lastRunAt === null)).toBe(true);
    expect(list.find((a) => a.code === 'site_form')!.available).toBe(false);
    expect(
      await refusal(setAutomation({ sessionToken: b.t, code: 'site_form', enabled: true })),
    ).toBe('automation_not_available');
  });

  it('owner and admin switch them on; a member, or the application manager, cannot', async () => {
    const b = await business();
    const admin = await person(b.org, 'admin');
    const member = await person(b.org, 'member');
    const on = await setAutomation({
      sessionToken: admin.token,
      code: 'lead_no_reply',
      enabled: true,
    });
    expect(on.enabled).toBe(true);
    expect(on.enabledAt).toBeInstanceOf(Date);
    expect(
      await refusal(
        setAutomation({ sessionToken: member.token, code: 'deal_stuck', enabled: true }),
      ),
    ).not.toBe('ok');
    // the application manager: a Hub member with role_in_app = 'manager' (MembershipRole has no
    // application_manager value); it runs ClientDesk but the automations stay owner / admin
    const manager = await person(b.org, 'member');
    await adminQuery(
      `UPDATE access.application_access SET role_in_app = 'manager' WHERE user_id = $1`,
      [manager.userId],
    );
    expect(
      await refusal(
        setAutomation({ sessionToken: manager.token, code: 'deal_stuck', enabled: true }),
      ),
    ).not.toBe('ok');
    // the settings within limits; unknown keys refused
    expect(
      await refusal(
        setAutomation({ sessionToken: b.t, code: 'lead_no_reply', settings: { hours: 0 } }),
      ),
    ).toBe('settings.hours:invalid');
    expect(
      await refusal(
        setAutomation({ sessionToken: b.t, code: 'deal_stuck', settings: { hours: 5 } }),
      ),
    ).toBe('settings.hours:unknown');
    const audit = await adminQuery<{ action: string; metadata: Record<string, unknown> }>(
      `SELECT action, metadata FROM audit.audit_log WHERE organization_id = $1
          AND action = 'crm.automation_updated' AND target_id = 'lead_no_reply'`,
      [b.org],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toMatchObject({ enabled: true, wasEnabled: false });
  });
});

describe("CR.13a — the rotation, in the lead's transaction", () => {
  it('unassigned leads go to the members in turn; someone without ClientDesk is skipped', async () => {
    const b = await business();
    const a = await person(b.org, 'member');
    const c = await person(b.org, 'member');
    expect(
      await refusal(setAutomation({ sessionToken: b.t, code: 'lead_round_robin', enabled: true })),
    ).toBe('settings.memberIds:required');
    await setAutomation({
      sessionToken: b.t,
      code: 'lead_round_robin',
      enabled: true,
      settings: { memberIds: [a.userId, c.userId] },
    });
    const owners: (string | null)[] = [];
    for (const name of ['L1', 'L2', 'L3']) {
      const lead = await createLead({ sessionToken: b.t, name, ownerUserId: null });
      owners.push(lead.ownerUserId);
    }
    expect(owners).toEqual([a.userId, c.userId, a.userId]);
    // a lead with an owner is not touched
    const mine = await createLead({ sessionToken: b.t, name: 'Al meu' });
    expect(mine.ownerUserId).toBe(b.owner.userId);
    // c loses access to ClientDesk → only a
    await adminQuery(
      `DELETE FROM access.application_access WHERE organization_id = $1 AND user_id = $2`,
      [b.org, c.userId],
    );
    const next = await createLead({ sessionToken: b.t, name: 'L4', ownerUserId: null });
    expect(next.ownerUserId).toBe(a.userId);
    const r = await runs(b.org);
    expect(r.filter((x) => x.code === 'lead_round_robin').map((x) => x.result)).toEqual([
      'done',
      'done',
      'done',
      'done',
    ]);
  });

  it('switched off → unassigned leads stay unassigned', async () => {
    const b = await business();
    const lead = await createLead({ sessionToken: b.t, name: 'Liber', ownerUserId: null });
    expect(lead.ownerUserId).toBeNull();
    expect(await runs(b.org)).toEqual([]);
  });
});

describe('CR.13a — deal won', () => {
  it('the tag „Client” on the contact and a follow-up task in 7 days, in the same transaction', async () => {
    const b = await business();
    const on = await setAutomation({ sessionToken: b.t, code: 'deal_won', enabled: true });
    expect(on.tagId).toBeTruthy();
    const c = await createContact({ sessionToken: b.t, name: 'Ana Pop' });
    const deal = await createDeal({ sessionToken: b.t, title: 'Pachet', contactId: c.id });
    await winDeal({ sessionToken: b.t, dealId: deal.id });
    expect((await getContact({ sessionToken: b.t, contactId: c.id })).tagIds).toContain(on.tagId);
    const t = await tasks(b.org, deal.id);
    expect(t).toHaveLength(1);
    expect(t[0]!.title).toBe('Follow-up după câștig');
    const [{ d }] = await adminQuery<{ d: string }>(
      `SELECT to_char(current_date + 7, 'YYYY-MM-DD') AS d`,
    );
    expect(t[0]!.due_on).toBe(d);
    // switching on again reuses the same tag
    await setAutomation({ sessionToken: b.t, code: 'deal_won', enabled: false });
    const again = await setAutomation({ sessionToken: b.t, code: 'deal_won', enabled: true });
    expect(again.tagId).toBe(on.tagId);
  });
});

describe('CR.13a — the jobs, from now on', () => {
  it('no reply 24 h → one task for the owner, once; a lead from before the switch-on is left', async () => {
    const b = await business();
    const old = await createLead({ sessionToken: b.t, name: 'Vechi' });
    await adminQuery(`UPDATE crm.lead SET created_at = now() - interval '3 days' WHERE id = $1`, [
      old.id,
    ]);
    await setAutomation({ sessionToken: b.t, code: 'lead_no_reply', enabled: true });
    await enabledAgo(b.org, 'lead_no_reply', '2 days');
    const lead = await createLead({ sessionToken: b.t, name: 'Nou' });
    const free = await createLead({
      sessionToken: b.t,
      name: 'Fără responsabil',
      ownerUserId: null,
    });
    await adminQuery(
      `UPDATE crm.lead SET created_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[])`,
      [[lead.id, free.id]],
    );
    const first = await runCrmAutomationJob('hourly');
    expect(first.errors).toEqual([]);
    expect(await tasks(b.org, lead.id)).toMatchObject([
      { title: 'Răspunde leadului', owner_user_id: b.owner.userId },
    ]);
    expect(await tasks(b.org, old.id)).toEqual([]);
    const second = await runCrmAutomationJob('hourly');
    expect(second.errors).toEqual([]);
    expect(await tasks(b.org, lead.id)).toHaveLength(1);
    const r = await runs(b.org);
    expect(r).toEqual(
      expect.arrayContaining([
        { code: 'lead_no_reply', subject_id: lead.id, result: 'done', reason: null },
        { code: 'lead_no_reply', subject_id: free.id, result: 'skipped', reason: 'no_owner' },
      ]),
    );
    expect(r.filter((x) => x.subject_id === old.id)).toEqual([]);
  });

  it('a deal stuck 14 days → a task; inactive 90 days → the tag „Reactivare” and its segment', async () => {
    const b = await business();
    const c = await createContact({ sessionToken: b.t, name: 'Ion' });
    const deal = await createDeal({ sessionToken: b.t, title: 'Blocat', contactId: c.id });
    await setAutomation({ sessionToken: b.t, code: 'deal_stuck', enabled: true });
    const idle = await setAutomation({ sessionToken: b.t, code: 'client_inactive', enabled: true });
    await enabledAgo(b.org, 'deal_stuck', '1 day');
    await enabledAgo(b.org, 'client_inactive', '1 day');
    await adminQuery(
      `UPDATE crm.deal SET stage_changed_at = now() - interval '14 days 1 hour',
              created_at = now() - interval '91 days' WHERE id = $1`,
      [deal.id],
    );
    const sleeper = await createContact({ sessionToken: b.t, name: 'Maria' });
    await adminQuery(
      `UPDATE crm.contact SET created_at = now() - interval '90 days 2 hours' WHERE id = $1`,
      [sleeper.id],
    );
    const report = await runCrmAutomationJob('daily');
    expect(report.errors).toEqual([]);
    expect(await tasks(b.org, deal.id)).toMatchObject([{ title: 'Mută dealul mai departe' }]);
    expect((await getContact({ sessionToken: b.t, contactId: sleeper.id })).tagIds).toContain(
      idle.tagId,
    );
    // Ion has a deal 14 days old: not inactive
    expect((await getContact({ sessionToken: b.t, contactId: c.id })).tagIds).not.toContain(
      idle.tagId,
    );
    const segments = await listSegments({ sessionToken: b.t });
    expect(segments.find((s) => s.id === idle.segmentId)?.name).toBe('Reactivare');
    // the task is an activity on the deal: no second task next day
    await runCrmAutomationJob('daily');
    expect(await tasks(b.org, deal.id)).toHaveLength(1);
  });
});

describe('CR.13a — the run history, RLS and grants', () => {
  it('filtered, newest first, page by page with the cursor (rows of one transaction)', async () => {
    const b = await business();
    const a = await person(b.org, 'member');
    await setAutomation({
      sessionToken: b.t,
      code: 'lead_round_robin',
      enabled: true,
      settings: { memberIds: [a.userId] },
    });
    for (let i = 0; i < 3; i += 1)
      await createLead({ sessionToken: b.t, name: `R${i}`, ownerUserId: null });
    // same created_at for all three (one transaction), as the audit bug of 03.12
    await adminQuery(
      `UPDATE crm.automation_run SET created_at = date_trunc('second', now()) WHERE organization_id = $1`,
      [b.org],
    );
    const seen: string[] = [];
    let before: string | null = null;
    for (;;) {
      const page = await listAutomationRuns({
        sessionToken: b.t,
        code: 'lead_round_robin',
        before,
      });
      seen.push(...page.runs.map((r) => r.id));
      expect(page.runs.every((r) => r.subjectName?.startsWith('R'))).toBe(true);
      if (!page.next) break;
      before = page.next;
    }
    expect(new Set(seen).size).toBe(3);
    expect((await listAutomationRuns({ sessionToken: b.t, result: 'failed' })).runs).toEqual([]);
    expect(await refusal(listAutomationRuns({ sessionToken: b.t, before: '2026-12-08' }))).toBe(
      'before:invalid',
    );
    expect(await refusal(listAutomationRuns({ sessionToken: a.token }))).not.toBe('ok');
    const lead = await getLead({
      sessionToken: b.t,
      leadId: (await createLead({ sessionToken: b.t, name: 'X', ownerUserId: null })).id,
    });
    expect(lead.ownerUserId).toBe(a.userId);
  });

  it('crm_rw: no UPDATE or DELETE on the runs, no DELETE on the settings; RLS on; the job function only lists', async () => {
    const [g] = await adminQuery<Record<string, boolean>>(
      `SELECT has_table_privilege('crm_rw', 'crm.automation_run', 'UPDATE') AS run_upd,
              has_table_privilege('crm_rw', 'crm.automation_run', 'DELETE') AS run_del,
              has_table_privilege('crm_rw', 'crm.automation_setting', 'DELETE') AS set_del,
              has_column_privilege('crm_rw', 'crm.automation_setting', 'organization_id', 'UPDATE') AS org_upd,
              has_column_privilege('crm_rw', 'crm.automation_setting', 'enabled', 'UPDATE') AS en_upd,
              (SELECT relrowsecurity FROM pg_class WHERE oid = 'crm.automation_run'::regclass) AS rls_run,
              (SELECT relrowsecurity FROM pg_class WHERE oid = 'crm.automation_setting'::regclass) AS rls_set,
              has_function_privilege('crm_rw', 'crm.automation_due(varchar)', 'EXECUTE') AS fn,
              has_function_privilege('public', 'crm.automation_due(varchar)', 'EXECUTE') AS fn_public`,
    );
    expect(g).toEqual({
      run_upd: false,
      run_del: false,
      set_del: false,
      org_upd: false,
      en_upd: true,
      rls_run: true,
      rls_set: true,
      fn: true,
      fn_public: false,
    });
  });
});
