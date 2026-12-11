import type { PoolClient } from 'pg';
import { getMemberApplicationAccess, type TenantContext } from '@ventora/access';
import { AuditActions, appendAuditEventInTx, type AuditSqlExecutor } from '@ventora/audit';
import { uuidv7 } from '@ventora/db-kit';
import { Conflict, Forbidden, InvalidInput } from '@ventora/errors';
import { withCrmModuleTx, withCrmTx } from './db';
import { requireMentionable } from './subjects';
import { requireId } from './validation';

/*
 * Lot CR.13a — the predefined automations of ClientDesk (D-WF-6: business settings, outside the
 * workflow engine; design S133 ClientDeskAutomations; SQL approved 08.12.2026).
 *
 * The six of the design:
 *   - lead_round_robin: a new lead without an owner → the next member of the rotation, in the same
 *     transaction as the lead (v1 ignores leave: there is no leave data yet, decision 08.12);
 *   - lead_no_reply: a new lead with no activity and no note for N hours (24) → a task for its
 *     owner, today (the hourly job);
 *   - deal_stuck: an open deal with no stage change and no activity for N days (14) → a task for
 *     its owner (the daily job; again after another stuck period);
 *   - deal_won: „Câștigat” → the tag „Client” on the deal's contact and a follow-up task after N
 *     days (7), in the same transaction as the win;
 *   - client_inactive: a contact with no deal, activity or note for N days (90) → the tag
 *     „Reactivare”, which the team segment „Reactivare” lists (the daily job). The EasyBook visits
 *     come with CR.12;
 *   - site_form: shown, not available until the public forms (CR.17).
 *
 * - Switched on, an automation applies from then on, never backwards (S133): `enabledAt`.
 * - Only the owner and the admins switch them on and configure them (decision 08.12): crm:settings
 *   and the Hub role.
 * - Every run: one row in crm.automation_run (done / skipped / failed, a reason code), idempotent
 *   on a deterministic key, and one audit row crm.automation_ran (actor system). The history is
 *   kept (decision 08.12): no retention job, never changed.
 * - The task titles and the tag / segment names are written in Romanian, as the predefined segment
 *   „N-au mai venit” (the design is Romanian only for now).
 */

export const AUTOMATION_CODES = [
  'lead_round_robin',
  'lead_no_reply',
  'deal_stuck',
  'deal_won',
  'client_inactive',
  'site_form',
] as const;
export type AutomationCode = (typeof AUTOMATION_CODES)[number];

/** The order of the design (S133): the order in which they may run for the same contact. */
const AVAILABLE: Record<AutomationCode, boolean> = {
  lead_round_robin: true,
  lead_no_reply: true,
  deal_stuck: true,
  deal_won: true,
  client_inactive: true,
  // CR.17: the public forms
  site_form: false,
};

/** What the business may set, per code, within limits (D-WF-6). */
export type AutomationSettings = {
  lead_round_robin: { memberIds: string[] };
  lead_no_reply: { hours: number };
  deal_stuck: { days: number };
  deal_won: { followUpDays: number };
  client_inactive: { days: number };
  site_form: Record<string, never>;
};

export const AUTOMATION_LIMITS = {
  members: 20,
  hours: { min: 1, max: 168, default: 24 },
  stuckDays: { min: 3, max: 90, default: 14 },
  followUpDays: { min: 1, max: 60, default: 7 },
  inactiveDays: { min: 30, max: 365, default: 90 },
  runsPage: 50,
} as const;

export const AUTOMATION_NAMES = {
  clientTag: 'Client',
  reactivationTag: 'Reactivare',
  reactivationSegment: 'Reactivare',
  noReplyTask: 'Răspunde leadului',
  stuckTask: 'Mută dealul mai departe',
  wonTask: 'Follow-up după câștig',
} as const;

/** The stored settings: the public part and what the server keeps for itself. */
type Stored = Record<string, unknown> & {
  enabledAt?: string;
  enabledBy?: string;
  /** lead_round_robin: the last member who got a lead. */
  lastUserId?: string;
  /** deal_won / client_inactive: the tag the automation puts. */
  tagId?: string;
  /** client_inactive: the team segment „Reactivare”. */
  segmentId?: string;
};

export type Automation = {
  code: AutomationCode;
  enabled: boolean;
  /** false: shown, cannot be switched on yet (site_form until CR.17). */
  available: boolean;
  settings: AutomationSettings[AutomationCode];
  /** deal_won / client_inactive: the tag it puts; client_inactive: the segment. */
  tagId: string | null;
  segmentId: string | null;
  enabledAt: Date | null;
  lastRunAt: Date | null;
  runs30d: number;
};

export type AutomationRunResult = 'done' | 'skipped' | 'failed';

export type AutomationRun = {
  id: string;
  code: AutomationCode;
  subjectType: 'lead' | 'deal' | 'contact';
  subjectId: string;
  /** The lead's, the deal's or the contact's name now („—” once anonymised); null if gone. */
  subjectName: string | null;
  result: AutomationRunResult;
  reason: string | null;
  createdAt: Date;
  /** The keyset cursor of this row (microseconds + id), for `before`. */
  cursor: string;
};

const int = (v: unknown, field: string, min: number, max: number): number => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
    throw new InvalidInput(field, 'invalid');
  return v as number;
};

const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);

function requireCode(v: unknown): AutomationCode {
  if (!(AUTOMATION_CODES as readonly unknown[]).includes(v))
    throw new InvalidInput('code', 'invalid');
  return v as AutomationCode;
}

/** The public settings, with the defaults. */
function publicSettings(code: AutomationCode, s: Stored): AutomationSettings[AutomationCode] {
  const L = AUTOMATION_LIMITS;
  switch (code) {
    case 'lead_round_robin':
      return { memberIds: Array.isArray(s.memberIds) ? (s.memberIds as string[]) : [] };
    case 'lead_no_reply':
      return { hours: num(s.hours, L.hours.default) };
    case 'deal_stuck':
      return { days: num(s.days, L.stuckDays.default) };
    case 'deal_won':
      return { followUpDays: num(s.followUpDays, L.followUpDays.default) };
    case 'client_inactive':
      return { days: num(s.days, L.inactiveDays.default) };
    case 'site_form':
      return {};
  }
}

/** Validates what the business sent for one code (only its own keys). */
function validateSettings(code: AutomationCode, raw: unknown): Record<string, unknown> {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new InvalidInput('settings', 'invalid');
  const r = raw as Record<string, unknown>;
  const L = AUTOMATION_LIMITS;
  const only = (keys: string[]) => {
    for (const k of Object.keys(r))
      if (!keys.includes(k)) throw new InvalidInput(`settings.${k}`, 'unknown');
  };
  switch (code) {
    case 'lead_round_robin': {
      only(['memberIds']);
      if (r.memberIds === undefined) return {};
      if (!Array.isArray(r.memberIds)) throw new InvalidInput('settings.memberIds', 'invalid');
      const ids = [...new Set(r.memberIds.map((v) => requireId('settings.memberIds', v)))];
      if (ids.length > L.members) throw new InvalidInput('settings.memberIds', 'too_many');
      return { memberIds: ids };
    }
    case 'lead_no_reply':
      only(['hours']);
      return r.hours === undefined
        ? {}
        : { hours: int(r.hours, 'settings.hours', L.hours.min, L.hours.max) };
    case 'deal_stuck':
      only(['days']);
      return r.days === undefined
        ? {}
        : { days: int(r.days, 'settings.days', L.stuckDays.min, L.stuckDays.max) };
    case 'deal_won':
      only(['followUpDays']);
      return r.followUpDays === undefined
        ? {}
        : {
            followUpDays: int(
              r.followUpDays,
              'settings.followUpDays',
              L.followUpDays.min,
              L.followUpDays.max,
            ),
          };
    case 'client_inactive':
      only(['days']);
      return r.days === undefined
        ? {}
        : { days: int(r.days, 'settings.days', L.inactiveDays.min, L.inactiveDays.max) };
    case 'site_form':
      only([]);
      return {};
  }
}

type SettingRow = { code: AutomationCode; enabled: boolean; settings: Stored; updated_at: Date };

async function readSetting(
  client: PoolClient,
  code: AutomationCode,
  lock = false,
): Promise<SettingRow | null> {
  const { rows } = await client.query<SettingRow>(
    `SELECT code, enabled, settings, updated_at FROM crm.automation_setting WHERE code = $1${
      lock ? ' FOR UPDATE' : ''
    }`,
    [code],
  );
  return rows[0] ?? null;
}

function toAutomation(
  code: AutomationCode,
  row: SettingRow | undefined,
  stats: { last: Date | null; runs: number } | undefined,
): Automation {
  const s = row?.settings ?? {};
  return {
    code,
    enabled: row?.enabled ?? false,
    available: AVAILABLE[code],
    settings: publicSettings(code, s),
    tagId: typeof s.tagId === 'string' ? s.tagId : null,
    segmentId: typeof s.segmentId === 'string' ? s.segmentId : null,
    enabledAt: row?.enabled && typeof s.enabledAt === 'string' ? new Date(s.enabledAt) : null,
    lastRunAt: stats?.last ?? null,
    runs30d: stats?.runs ?? 0,
  };
}

// ── the list and the settings ──────────────────────────────────────────────────────────────────

/** The six automations, in the order of the design, with the last run and the runs in 30 days. */
export async function listAutomationsInOrg(ctx: TenantContext): Promise<Automation[]> {
  return withCrmTx(
    ctx.organizationId,
    async (client) => {
      const settings = await client.query<SettingRow>(
        `SELECT code, enabled, settings, updated_at FROM crm.automation_setting`,
      );
      const stats = await client.query<{ code: AutomationCode; last: Date | null; runs: number }>(
        `SELECT code, max(created_at) AS last,
                count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS runs
           FROM crm.automation_run GROUP BY code`,
      );
      const byCode = new Map(settings.rows.map((r) => [r.code, r]));
      const statsBy = new Map(stats.rows.map((r) => [r.code, { last: r.last, runs: r.runs }]));
      return AUTOMATION_CODES.map((c) => toAutomation(c, byCode.get(c), statsBy.get(c)));
    },
    true,
  );
}

/** Owner and admins only (decision 08.12), on top of crm:settings. */
export function requireAutomationManager(ctx: TenantContext): void {
  if (ctx.role !== 'owner' && ctx.role !== 'admin') throw new Forbidden();
}

/** An active tag with this name (case ignored), or a new one; returns its id. */
async function ensureTag(
  client: PoolClient,
  exec: AuditSqlExecutor,
  ctx: TenantContext,
  name: string,
  color: string,
): Promise<string> {
  const found = await client.query<{ id: string }>(
    `SELECT id FROM crm.tag WHERE lower(name) = lower($1) AND deleted_at IS NULL`,
    [name],
  );
  if (found.rows[0]) return found.rows[0].id;
  const id = uuidv7();
  await client.query(
    `INSERT INTO crm.tag (id, organization_id, name, color, created_by_user_id) VALUES ($1, $2, $3, $4, $5)`,
    [id, ctx.organizationId, name, color, ctx.userId],
  );
  await appendAuditEventInTx(exec, {
    category: 'crm',
    action: AuditActions.crmTagCreated,
    outcome: 'success',
    actorType: 'user',
    actorId: ctx.userId,
    organizationId: ctx.organizationId,
    targetType: 'crm_tag',
    targetId: id,
    metadata: { color, automation: true },
  });
  return id;
}

/** The team segment „Reactivare” on the tag (kept if it still exists), or a new one. */
async function ensureSegment(
  client: PoolClient,
  exec: AuditSqlExecutor,
  ctx: TenantContext,
  tagId: string,
  current: string | undefined,
): Promise<string> {
  if (current) {
    const still = await client.query(
      `SELECT 1 FROM crm.segment WHERE id = $1 AND deleted_at IS NULL`,
      [current],
    );
    if (still.rowCount) return current;
  }
  const id = uuidv7();
  await client.query(
    `INSERT INTO crm.segment (id, organization_id, name, rules, match, visibility, created_by_user_id)
     VALUES ($1, $2, $3, $4::jsonb, 'all', 'team', $5)`,
    [
      id,
      ctx.organizationId,
      AUTOMATION_NAMES.reactivationSegment,
      JSON.stringify([{ field: 'tag', op: 'has', value: tagId }]),
      ctx.userId,
    ],
  );
  await appendAuditEventInTx(exec, {
    category: 'crm',
    action: AuditActions.crmSegmentCreated,
    outcome: 'success',
    actorType: 'user',
    actorId: ctx.userId,
    organizationId: ctx.organizationId,
    targetType: 'crm_segment',
    targetId: id,
    metadata: { automation: 'client_inactive' },
  });
  return id;
}

/**
 * Switch on / off and configure one automation. Switching on sets `enabledAt` (from now on, not
 * backwards); the rotation needs at least one member who works in ClientDesk.
 */
export async function setAutomationInOrg(
  ctx: TenantContext,
  input: { code?: unknown; enabled?: unknown; settings?: unknown },
): Promise<Automation> {
  requireAutomationManager(ctx);
  const code = requireCode(input.code);
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean')
    throw new InvalidInput('enabled', 'invalid');
  const changes = validateSettings(code, input.settings);
  if (input.enabled === undefined && Object.keys(changes).length === 0)
    throw new InvalidInput('settings', 'required');
  if (input.enabled === true && !AVAILABLE[code]) throw new Conflict('automation_not_available');
  const members = (changes.memberIds as string[] | undefined) ?? null;
  if (members?.length) await requireMentionable(ctx, null, members, 'settings.memberIds');

  return withCrmTx(ctx.organizationId, async (client, exec) => {
    const row = await readSetting(client, code, true);
    const before: Stored = row?.settings ?? {};
    const wasOn = row?.enabled ?? false;
    const on = input.enabled === undefined ? wasOn : input.enabled;
    const next: Stored = { ...before, ...changes };
    if (on && !wasOn) {
      next.enabledAt = new Date().toISOString();
      next.enabledBy = ctx.userId;
    }
    if (on && code === 'lead_round_robin') {
      const ids = Array.isArray(next.memberIds) ? next.memberIds : [];
      if (ids.length === 0) throw new InvalidInput('settings.memberIds', 'required');
    }
    if (on && !wasOn && code === 'deal_won') {
      next.tagId = await ensureTag(client, exec, ctx, AUTOMATION_NAMES.clientTag, 'lime');
    }
    if (on && !wasOn && code === 'client_inactive') {
      next.tagId = await ensureTag(client, exec, ctx, AUTOMATION_NAMES.reactivationTag, 'amber');
      next.segmentId = await ensureSegment(client, exec, ctx, next.tagId, before.segmentId);
    }
    await client.query(
      `INSERT INTO crm.automation_setting (organization_id, code, enabled, settings, updated_by, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, now())
       ON CONFLICT (organization_id, code) DO UPDATE
         SET enabled = EXCLUDED.enabled, settings = EXCLUDED.settings,
             updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [ctx.organizationId, code, on, JSON.stringify(next), ctx.userId],
    );
    await appendAuditEventInTx(exec, {
      category: 'crm',
      action: AuditActions.crmAutomationUpdated,
      outcome: 'success',
      actorType: 'user',
      actorId: ctx.userId,
      organizationId: ctx.organizationId,
      targetType: 'crm_automation',
      targetId: code,
      metadata: { enabled: on, wasEnabled: wasOn, fields: Object.keys(changes) },
    });
    const updated = await readSetting(client, code);
    return toAutomation(code, updated ?? undefined, undefined);
  });
}

// ── the runs ───────────────────────────────────────────────────────────────────────────────────

type RunWrite = {
  code: AutomationCode;
  subjectType: 'lead' | 'deal' | 'contact';
  subjectId: string;
  key: string;
};

/**
 * Claims a run (the idempotency key): null if it already ran. The result is written with it;
 * `finishRun` adds the audit row.
 */
async function recordRun(
  client: PoolClient,
  exec: AuditSqlExecutor,
  organizationId: string,
  run: RunWrite,
  result: AutomationRunResult,
  reason: string | null,
  extra: Record<string, unknown> = {},
): Promise<string | null> {
  const id = uuidv7();
  const { rowCount } = await client.query(
    `INSERT INTO crm.automation_run
       (id, organization_id, code, subject_type, subject_id, result, reason, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [id, organizationId, run.code, run.subjectType, run.subjectId, result, reason, run.key],
  );
  if (!rowCount) return null;
  await appendAuditEventInTx(exec, {
    category: 'crm',
    action: AuditActions.crmAutomationRan,
    outcome: result === 'failed' ? 'failure' : 'success',
    actorType: 'system',
    organizationId,
    targetType: 'crm_automation_run',
    targetId: id,
    metadata: {
      code: run.code,
      subjectType: run.subjectType,
      subjectId: run.subjectId,
      result,
      reason,
      ...extra,
    },
  });
  return id;
}

/** Whether a key already ran (checked before doing the work, then claimed by recordRun). */
async function ran(client: PoolClient, key: string): Promise<boolean> {
  const { rowCount } = await client.query(
    `SELECT 1 FROM crm.automation_run WHERE idempotency_key = $1`,
    [key],
  );
  return (rowCount ?? 0) > 0;
}

async function insertTask(
  client: PoolClient,
  organizationId: string,
  task: {
    title: string;
    subjectType: 'lead' | 'deal';
    subjectId: string;
    ownerUserId: string;
    createdByUserId: string;
    inDays: number;
  },
): Promise<string> {
  const id = uuidv7();
  await client.query(
    `INSERT INTO crm.activity
       (id, organization_id, kind, title, subject_type, subject_id, owner_user_id, due_on,
        created_by_user_id)
     VALUES ($1, $2, 'task', $3, $4, $5, $6, current_date + $7::int, $8)`,
    [
      id,
      organizationId,
      task.title,
      task.subjectType,
      task.subjectId,
      task.ownerUserId,
      task.inDays,
      task.createdByUserId,
    ],
  );
  return id;
}

async function activeMember(ctx: TenantContext, userId: string): Promise<boolean> {
  try {
    const access = await getMemberApplicationAccess(ctx, userId, 'crm');
    return access.status === 'active' && access.hasAccess;
  } catch {
    return false;
  }
}

/**
 * lead_round_robin, in the lead's transaction: a new lead without an owner goes to the member
 * after the last one, among those who still work in ClientDesk. Returns the owner, or null.
 */
export async function rotateNewLeadInTx(
  client: PoolClient,
  exec: AuditSqlExecutor,
  ctx: TenantContext,
  leadId: string,
): Promise<string | null> {
  const row = await readSetting(client, 'lead_round_robin', true);
  if (!row?.enabled) return null;
  const run: RunWrite = {
    code: 'lead_round_robin',
    subjectType: 'lead',
    subjectId: leadId,
    key: `lead_round_robin:${leadId}`,
  };
  const members = Array.isArray(row.settings.memberIds) ? (row.settings.memberIds as string[]) : [];
  const last = members.indexOf(row.settings.lastUserId ?? '');
  const order = members.map((_, i) => members[(last + 1 + i) % members.length]!);
  let owner: string | null = null;
  for (const userId of order) {
    if (await activeMember(ctx, userId)) {
      owner = userId;
      break;
    }
  }
  if (!owner) {
    await recordRun(client, exec, ctx.organizationId, run, 'skipped', 'no_member');
    return null;
  }
  await client.query(`UPDATE crm.lead SET owner_user_id = $2 WHERE id = $1`, [leadId, owner]);
  await client.query(
    `UPDATE crm.automation_setting SET settings = settings || jsonb_build_object('lastUserId', $1::text)
      WHERE code = 'lead_round_robin'`,
    [owner],
  );
  await recordRun(client, exec, ctx.organizationId, run, 'done', null, { ownerUserId: owner });
  return owner;
}

/**
 * deal_won, in the win's transaction: the tag „Client” on the deal's contact and a follow-up task
 * for the deal's owner (or whoever won it) after N days.
 */
export async function onDealWonInTx(
  client: PoolClient,
  exec: AuditSqlExecutor,
  ctx: TenantContext,
  deal: { id: string; contact_id: string | null; owner_user_id: string | null },
): Promise<void> {
  const row = await readSetting(client, 'deal_won');
  if (!row?.enabled) return;
  const { rows: at } = await client.query<{ t: string }>(
    `SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS') AS t`,
  );
  const run: RunWrite = {
    code: 'deal_won',
    subjectType: 'deal',
    subjectId: deal.id,
    key: `deal_won:${deal.id}:${at[0]!.t}`,
  };
  const s = row.settings;
  let tagged = false;
  let reason: string | null = null;
  if (deal.contact_id && typeof s.tagId === 'string') {
    const tag = await client.query(`SELECT 1 FROM crm.tag WHERE id = $1 AND deleted_at IS NULL`, [
      s.tagId,
    ]);
    if (!tag.rowCount) reason = 'tag_missing';
    else {
      const r = await client.query(
        `UPDATE crm.contact SET tag_ids = array_append(tag_ids, $2::uuid)
          WHERE id = $1 AND deleted_at IS NULL AND NOT ($2::uuid = ANY(tag_ids))
            AND cardinality(tag_ids) < 50`,
        [deal.contact_id, s.tagId],
      );
      tagged = (r.rowCount ?? 0) > 0;
    }
  } else if (!deal.contact_id) reason = 'no_contact';
  const taskId = await insertTask(client, ctx.organizationId, {
    title: AUTOMATION_NAMES.wonTask,
    subjectType: 'deal',
    subjectId: deal.id,
    ownerUserId: deal.owner_user_id ?? ctx.userId,
    createdByUserId: ctx.userId,
    inDays: num(s.followUpDays, AUTOMATION_LIMITS.followUpDays.default),
  });
  await recordRun(client, exec, ctx.organizationId, run, 'done', reason, { taskId, tagged });
}

// ── the jobs ───────────────────────────────────────────────────────────────────────────────────

export type AutomationJobReport = {
  businesses: number;
  done: number;
  skipped: number;
  errors: Array<{ organizationId: string; code: AutomationCode; error: unknown }>;
};

/** At most this many subjects per business and automation in one run; the rest next time. */
const BATCH = 200;

type Due = { organization_id: string; settings: Stored };

async function due(code: AutomationCode): Promise<Due[]> {
  return withCrmModuleTx(async (client) => {
    const { rows } = await client.query<Due>(
      `SELECT organization_id::text, settings FROM crm.automation_due($1)`,
      [code],
    );
    return rows;
  });
}

type Counts = { done: number; skipped: number };

/** One run at a time per business and automation (two job runs never make the same task twice). */
async function lockRunner(client: PoolClient, code: AutomationCode): Promise<void> {
  await client.query(
    `SELECT pg_advisory_xact_lock(hashtext('crm.automation'), hashtext($1 || ':' || current_setting('app.organization_id', true)))`,
    [code],
  );
}

/** lead_no_reply: new leads since the switch-on, with no activity and no note for N hours. */
async function noReply(organizationId: string, s: Stored): Promise<Counts> {
  const hours = num(s.hours, AUTOMATION_LIMITS.hours.default);
  return withCrmTx(organizationId, async (client, exec) => {
    await lockRunner(client, 'lead_no_reply');
    const { rows } = await client.query<{ id: string; owner_user_id: string | null }>(
      `SELECT l.id, l.owner_user_id FROM crm.lead l
        WHERE l.state = 'new' AND l.deleted_at IS NULL
          AND l.created_at >= $1::timestamptz
          AND l.created_at <= now() - make_interval(hours => $2::int)
          AND NOT EXISTS (SELECT 1 FROM crm.activity a WHERE a.subject_type = 'lead'
                            AND a.subject_id = l.id AND a.deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM crm.note n WHERE n.subject_type = 'lead'
                            AND n.subject_id = l.id AND n.deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM crm.automation_run r
                           WHERE r.idempotency_key = 'lead_no_reply:' || l.id::text)
        ORDER BY l.created_at LIMIT ${BATCH}`,
      [s.enabledAt, hours],
    );
    const counts: Counts = { done: 0, skipped: 0 };
    for (const lead of rows) {
      const run: RunWrite = {
        code: 'lead_no_reply',
        subjectType: 'lead',
        subjectId: lead.id,
        key: `lead_no_reply:${lead.id}`,
      };
      if (!lead.owner_user_id) {
        if (await recordRun(client, exec, organizationId, run, 'skipped', 'no_owner'))
          counts.skipped += 1;
        continue;
      }
      if (await ran(client, run.key)) continue;
      const taskId = await insertTask(client, organizationId, {
        title: AUTOMATION_NAMES.noReplyTask,
        subjectType: 'lead',
        subjectId: lead.id,
        ownerUserId: lead.owner_user_id,
        createdByUserId: s.enabledBy ?? lead.owner_user_id,
        inDays: 0,
      });
      await recordRun(client, exec, organizationId, run, 'done', null, { taskId });
      counts.done += 1;
    }
    return counts;
  });
}

/** deal_stuck: open deals that became stuck since the switch-on (no move, no activity N days). */
async function stuck(organizationId: string, s: Stored): Promise<Counts> {
  const days = num(s.days, AUTOMATION_LIMITS.stuckDays.default);
  return withCrmTx(organizationId, async (client, exec) => {
    await lockRunner(client, 'deal_stuck');
    const { rows } = await client.query<{
      id: string;
      owner_user_id: string | null;
      moved: string;
    }>(
      `SELECT id, owner_user_id, to_char(moved AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS') AS moved
         FROM (SELECT d.id, d.owner_user_id,
                      GREATEST(d.stage_changed_at, (SELECT max(COALESCE(a.done_at, a.created_at))
                        FROM crm.activity a WHERE a.subject_type = 'deal' AND a.subject_id = d.id
                         AND a.deleted_at IS NULL)) AS moved
                 FROM crm.deal d WHERE d.status = 'open' AND d.deleted_at IS NULL) x
        WHERE moved <= now() - make_interval(days => $2::int)
          AND moved + make_interval(days => $2::int) >= $1::timestamptz
          AND NOT EXISTS (SELECT 1 FROM crm.automation_run r WHERE r.idempotency_key =
                'deal_stuck:' || x.id::text || ':' || to_char(moved AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'))
        ORDER BY moved LIMIT ${BATCH}`,
      [s.enabledAt, days],
    );
    const counts: Counts = { done: 0, skipped: 0 };
    for (const deal of rows) {
      const run: RunWrite = {
        code: 'deal_stuck',
        subjectType: 'deal',
        subjectId: deal.id,
        key: `deal_stuck:${deal.id}:${deal.moved}`,
      };
      if (!deal.owner_user_id) {
        if (await recordRun(client, exec, organizationId, run, 'skipped', 'no_owner'))
          counts.skipped += 1;
        continue;
      }
      if (await ran(client, run.key)) continue;
      const taskId = await insertTask(client, organizationId, {
        title: AUTOMATION_NAMES.stuckTask,
        subjectType: 'deal',
        subjectId: deal.id,
        ownerUserId: deal.owner_user_id,
        createdByUserId: s.enabledBy ?? deal.owner_user_id,
        inDays: 0,
      });
      await recordRun(client, exec, organizationId, run, 'done', null, { taskId });
      counts.done += 1;
    }
    return counts;
  });
}

/**
 * client_inactive: contacts that became inactive since the switch-on — no deal change, activity or
 * note for N days (the EasyBook visits come with CR.12) — get the tag „Reactivare”.
 */
async function inactive(organizationId: string, s: Stored): Promise<Counts> {
  const days = num(s.days, AUTOMATION_LIMITS.inactiveDays.default);
  return withCrmTx(organizationId, async (client, exec) => {
    await lockRunner(client, 'client_inactive');
    const counts: Counts = { done: 0, skipped: 0 };
    const tagId = typeof s.tagId === 'string' ? s.tagId : null;
    const tag = tagId
      ? await client.query(`SELECT 1 FROM crm.tag WHERE id = $1 AND deleted_at IS NULL`, [tagId])
      : null;
    const { rows } = await client.query<{ id: string; last: string; is_full: boolean }>(
      `SELECT id, to_char(last AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS') AS last, is_full
         FROM (SELECT c.id, cardinality(c.tag_ids) >= 50 AS is_full, c.tag_ids,
                      GREATEST(c.created_at,
                        (SELECT max(COALESCE(a.done_at, a.created_at)) FROM crm.activity a
                          WHERE a.subject_type = 'contact' AND a.subject_id = c.id AND a.deleted_at IS NULL),
                        (SELECT max(n.created_at) FROM crm.note n
                          WHERE n.subject_type = 'contact' AND n.subject_id = c.id AND n.deleted_at IS NULL),
                        (SELECT max(GREATEST(d.stage_changed_at, d.closed_at, d.created_at)) FROM crm.deal d
                          WHERE d.contact_id = c.id AND d.deleted_at IS NULL)) AS last
                 FROM crm.contact c WHERE c.deleted_at IS NULL) x
        WHERE last <= now() - make_interval(days => $2::int)
          AND last + make_interval(days => $2::int) >= $1::timestamptz
          AND ($3::uuid IS NULL OR NOT ($3::uuid = ANY(tag_ids)))
          AND NOT EXISTS (SELECT 1 FROM crm.automation_run r WHERE r.idempotency_key =
                'client_inactive:' || x.id::text || ':' || to_char(last AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'))
        ORDER BY last LIMIT ${BATCH}`,
      [s.enabledAt, days, tagId],
    );
    for (const c of rows) {
      const run: RunWrite = {
        code: 'client_inactive',
        subjectType: 'contact',
        subjectId: c.id,
        key: `client_inactive:${c.id}:${c.last}`,
      };
      const why = !tag?.rowCount ? 'tag_missing' : c.is_full ? 'too_many_tags' : null;
      if (why) {
        if (await recordRun(client, exec, organizationId, run, 'skipped', why)) counts.skipped += 1;
        continue;
      }
      if (await ran(client, run.key)) continue;
      await client.query(
        `UPDATE crm.contact SET tag_ids = array_append(tag_ids, $2::uuid)
          WHERE id = $1 AND NOT ($2::uuid = ANY(tag_ids))`,
        [c.id, tagId],
      );
      await recordRun(client, exec, organizationId, run, 'done', null);
      counts.done += 1;
    }
    return counts;
  });
}

const RUNNERS: Partial<Record<AutomationCode, (org: string, s: Stored) => Promise<Counts>>> = {
  lead_no_reply: noReply,
  deal_stuck: stuck,
  client_inactive: inactive,
};

/**
 * The platform jobs: `hourly` runs lead_no_reply, `daily` deal_stuck and client_inactive. A first
 * cheap step: no business with the automation on → nothing else. Each business in its own
 * transaction; one that fails does not stop the others.
 */
export async function runCrmAutomationJob(
  schedule: 'hourly' | 'daily',
): Promise<AutomationJobReport> {
  const codes: AutomationCode[] =
    schedule === 'hourly' ? ['lead_no_reply'] : ['deal_stuck', 'client_inactive'];
  const report: AutomationJobReport = { businesses: 0, done: 0, skipped: 0, errors: [] };
  const seen = new Set<string>();
  for (const code of codes) {
    const run = RUNNERS[code]!;
    for (const item of await due(code)) {
      seen.add(item.organization_id);
      if (typeof item.settings.enabledAt !== 'string') continue;
      try {
        const c = await run(item.organization_id, item.settings);
        report.done += c.done;
        report.skipped += c.skipped;
      } catch (error) {
        report.errors.push({ organizationId: item.organization_id, code, error });
      }
    }
  }
  report.businesses = seen.size;
  return report;
}

// ── the history ────────────────────────────────────────────────────────────────────────────────

const CURSOR_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|[0-9a-f-]{36}$/;

/**
 * „Istoricul rulărilor” (S133): filter by automation and result, newest first, 50 per page, the
 * next page with the cursor of the last row (microseconds + id, never a JS date).
 */
export async function listAutomationRunsInOrg(
  ctx: TenantContext,
  filters: { code?: unknown; result?: unknown; before?: unknown },
): Promise<{ runs: AutomationRun[]; next: string | null }> {
  requireAutomationManager(ctx);
  const code =
    filters.code === undefined || filters.code === null ? null : requireCode(filters.code);
  const result =
    filters.result === undefined || filters.result === null
      ? null
      : (['done', 'skipped', 'failed'] as const).find((r) => r === filters.result);
  if (filters.result !== undefined && filters.result !== null && !result)
    throw new InvalidInput('result', 'invalid');
  let ts: string | null = null;
  let id: string | null = null;
  if (filters.before !== undefined && filters.before !== null) {
    if (typeof filters.before !== 'string' || !CURSOR_RE.test(filters.before))
      throw new InvalidInput('before', 'invalid');
    [ts, id] = filters.before.split('|') as [string, string];
  }
  const limit = AUTOMATION_LIMITS.runsPage;
  return withCrmTx(
    ctx.organizationId,
    async (client) => {
      const { rows } = await client.query<{
        id: string;
        code: AutomationCode;
        subject_type: 'lead' | 'deal' | 'contact';
        subject_id: string;
        subject_name: string | null;
        result: AutomationRunResult;
        reason: string | null;
        created_at: Date;
        cursor: string;
      }>(
        `SELECT r.id, r.code, r.subject_type, r.subject_id, r.result, r.reason, r.created_at,
                to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || r.id AS cursor,
                CASE r.subject_type
                  WHEN 'lead' THEN (SELECT l.name FROM crm.lead l WHERE l.id = r.subject_id)
                  WHEN 'deal' THEN (SELECT d.title FROM crm.deal d WHERE d.id = r.subject_id)
                  ELSE (SELECT c.name FROM crm.contact c WHERE c.id = r.subject_id)
                END AS subject_name
           FROM crm.automation_run r
          WHERE ($1::varchar IS NULL OR r.code = $1)
            AND ($2::varchar IS NULL OR r.result = $2)
            AND ($3::timestamptz IS NULL OR (r.created_at, r.id) < ($3::timestamptz, $4::uuid))
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT ${limit + 1}`,
        [code, result ?? null, ts, id],
      );
      const page = rows.slice(0, limit).map((r): AutomationRun => ({
        id: r.id,
        code: r.code,
        subjectType: r.subject_type,
        subjectId: r.subject_id,
        subjectName: r.subject_name,
        result: r.result,
        reason: r.reason,
        createdAt: r.created_at,
        cursor: r.cursor,
      }));
      return { runs: page, next: rows.length > limit ? page[page.length - 1]!.cursor : null };
    },
    true,
  );
}
