import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import {
  AuditActions,
  appendAuditEventInTx,
  closeAuditPools,
  pgExecutor,
  readAuditLogAsFounder,
  readOrganizationAuditLog,
  runWithRequestContext,
  writeAuditEvent,
} from '../index';
import type { AuditEvent } from '../index';

const APP_URL = process.env.DATABASE_URL ?? '';
const FOUNDER_URL = process.env.DATABASE_URL_FOUNDER ?? '';
const ADMIN_URL = process.env.DIRECT_URL ?? '';
if (!APP_URL || !FOUNDER_URL || !ADMIN_URL) {
  throw new Error(
    'DATABASE_URL_TEST, DATABASE_URL_FOUNDER_TEST and DATABASE_URL_ADMIN_TEST are required',
  );
}

let adminPool: Pool;
let appPool: Pool;
let founderPool: Pool;

beforeAll(() => {
  adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
  appPool = new Pool({ connectionString: APP_URL, max: 2 });
  founderPool = new Pool({ connectionString: FOUNDER_URL, max: 2 });
});

afterAll(async () => {
  await closeAuditPools();
  await Promise.all([adminPool.end(), appPool.end(), founderPool.end()]);
});

function event(overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    category: 'identity',
    action: 'auth.login_succeeded',
    outcome: 'success',
    actorType: 'user',
    actorId: crypto.randomUUID(),
    ...overrides,
  };
}

async function adminRow(id: string) {
  const { rows } = await adminPool.query(
    `SELECT *, host(ip) AS ip_text FROM audit.audit_log WHERE id = $1::uuid`,
    [id],
  );
  return rows[0];
}

/** Runs `fn` on one connection of `pool` inside BEGIN … ROLLBACK. */
async function inTx<T>(pool: Pool, fn: (q: Pool['query']) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client.query.bind(client) as Pool['query']);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
  }
}

describe('TA.1 — append_event writes the row, created_at comes from the DB', () => {
  it('writes every column and stamps created_at with the database clock', async () => {
    const { rows: before } = await adminPool.query('SELECT clock_timestamp() AS t');
    const orgId = crypto.randomUUID();
    const id = await writeAuditEvent(
      event({
        organizationId: orgId,
        targetType: 'user',
        targetId: 'target-1',
        metadata: { scope: 'one', createdAt: '1999-01-01T00:00:00Z' },
      }),
      { mode: 'required' },
    );
    const { rows: after } = await adminPool.query('SELECT clock_timestamp() AS t');

    const row = await adminRow(id!);
    expect(row.category).toBe('identity');
    expect(row.action).toBe('auth.login_succeeded');
    expect(row.outcome).toBe('success');
    expect(row.actor_type).toBe('user');
    expect(row.organization_id).toBe(orgId);
    expect(row.target_type).toBe('user');
    expect(row.target_id).toBe('target-1');
    // a timestamp in metadata never becomes created_at
    expect(row.created_at.getTime()).toBeGreaterThanOrEqual(before[0].t.getTime());
    expect(row.created_at.getTime()).toBeLessThanOrEqual(after[0].t.getTime());
  });

  it('the writer cannot pass created_at: append_event has no such parameter', async () => {
    const { rows } = await adminPool.query(
      `SELECT pg_get_function_identity_arguments('audit.append_event'::regproc) AS args`,
    );
    expect(rows[0].args).not.toMatch(/created_at/);
  });
});

describe('TA.2 / TA.3 — app_runtime cannot UPDATE or DELETE', () => {
  let rowId: string;
  beforeAll(async () => {
    rowId = (await writeAuditEvent(event(), { mode: 'required' }))!;
  });

  for (const role of [null, 'audit_writer', 'audit_org_reader']) {
    it(`UPDATE as app_runtime${role ? ` → ${role}` : ''} → permission denied`, async () => {
      await expect(
        inTx(appPool, async (q) => {
          if (role) await q(`SET LOCAL ROLE ${role}`);
          await q(`UPDATE audit.audit_log SET outcome = 'failure' WHERE id = $1::uuid`, [rowId]);
        }),
      ).rejects.toThrow(/permission denied/i);
    });

    it(`DELETE as app_runtime${role ? ` → ${role}` : ''} → permission denied`, async () => {
      await expect(
        inTx(appPool, async (q) => {
          if (role) await q(`SET LOCAL ROLE ${role}`);
          await q(`DELETE FROM audit.audit_log WHERE id = $1::uuid`, [rowId]);
        }),
      ).rejects.toThrow(/permission denied/i);
    });
  }

  it('founder_runtime → audit_founder_reader: UPDATE / DELETE → permission denied', async () => {
    for (const sql of [
      `UPDATE audit.audit_log SET outcome = 'failure' WHERE id = $1::uuid`,
      `DELETE FROM audit.audit_log WHERE id = $1::uuid`,
    ]) {
      await expect(
        inTx(founderPool, async (q) => {
          await q('SET LOCAL ROLE audit_founder_reader');
          await q(sql, [rowId]);
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });
});

describe('TA.4 / TA.5 — immutability trigger also blocks postgres', () => {
  let rowId: string;
  beforeAll(async () => {
    rowId = (await writeAuditEvent(event(), { mode: 'required' }))!;
  });

  it('postgres UPDATE → trigger exception', async () => {
    await expect(
      adminPool.query(`UPDATE audit.audit_log SET outcome = 'failure' WHERE id = $1::uuid`, [
        rowId,
      ]),
    ).rejects.toThrow(/audit_log_immutable: UPDATE/);
  });

  it('postgres DELETE → trigger exception', async () => {
    await expect(
      adminPool.query(`DELETE FROM audit.audit_log WHERE id = $1::uuid`, [rowId]),
    ).rejects.toThrow(/audit_log_immutable: DELETE/);
  });

  it('postgres TRUNCATE → trigger exception', async () => {
    await expect(adminPool.query('TRUNCATE audit.audit_log')).rejects.toThrow(
      /audit_log_immutable: TRUNCATE/,
    );
  });

  it('row is unchanged afterwards', async () => {
    const row = await adminRow(rowId);
    expect(row.outcome).toBe('success');
  });
});

describe('TA.6 — no direct INSERT, only through the function', () => {
  const insertSql = `INSERT INTO audit.audit_log (category, action, outcome, actor_type)
                     VALUES ('identity', 'auth.login_succeeded', 'success', 'user')`;

  it('app_runtime without role → permission denied', async () => {
    await expect(inTx(appPool, (q) => q(insertSql))).rejects.toThrow(/permission denied/i);
  });

  it('app_runtime → audit_writer → INSERT permission denied', async () => {
    await expect(
      inTx(appPool, async (q) => {
        await q('SET LOCAL ROLE audit_writer');
        await q(insertSql);
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  it('audit_writer cannot read the log', async () => {
    await expect(
      inTx(appPool, async (q) => {
        await q('SET LOCAL ROLE audit_writer');
        await q('SELECT 1 FROM audit.audit_log LIMIT 1');
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  it('PUBLIC has no EXECUTE on append_event; only audit_writer has', async () => {
    const { rows } = await adminPool.query(
      `SELECT r.rolname, has_function_privilege(r.rolname, 'audit.append_event(text,text,text,text,text,text,uuid,uuid,text,text,inet,text,text,jsonb)', 'EXECUTE') AS can
         FROM pg_roles r
        WHERE r.rolname IN ('audit_writer', 'audit_org_reader', 'audit_founder_reader', 'app_runtime', 'founder_runtime')`,
    );
    const can = Object.fromEntries(rows.map((r) => [r.rolname, r.can]));
    expect(can.audit_writer).toBe(true);
    expect(can.audit_org_reader).toBe(false);
    expect(can.audit_founder_reader).toBe(false);
    // NOINHERIT login roles: no privilege until SET ROLE audit_writer
    expect(can.app_runtime).toBe(false);
    expect(can.founder_runtime).toBe(false);
  });
});

describe('TA.7 — RLS: an organization reads only its own rows', () => {
  const orgA = crypto.randomUUID();
  const orgB = crypto.randomUUID();
  const marker = crypto.randomUUID();
  let ids: { a: string; b: string; none: string };

  beforeAll(async () => {
    const md = { marker };
    ids = {
      a: (await writeAuditEvent(event({ organizationId: orgA, metadata: md }), {
        mode: 'required',
      }))!,
      b: (await writeAuditEvent(event({ organizationId: orgB, metadata: md }), {
        mode: 'required',
      }))!,
      none: (await writeAuditEvent(event({ metadata: md }), { mode: 'required' }))!,
    };
  });

  async function visibleIds(orgSetting: string | null): Promise<string[]> {
    return inTx(appPool, async (q) => {
      await q('SET LOCAL ROLE audit_org_reader');
      if (orgSetting !== null)
        await q(`SELECT set_config('app.organization_id', $1, true)`, [orgSetting]);
      const { rows } = await q(
        `SELECT id::text AS id FROM audit.audit_log WHERE metadata->>'marker' = $1`,
        [marker],
      );
      return rows.map((r: { id: string }) => r.id);
    });
  }

  it('org A sees only org A (even without a WHERE on organization_id)', async () => {
    expect(await visibleIds(orgA)).toEqual([ids.a]);
  });

  it('no app.organization_id → 0 rows (fail-safe)', async () => {
    expect(await visibleIds(null)).toEqual([]);
    expect(await visibleIds('')).toEqual([]);
  });

  it('rows with organization_id NULL are invisible to organizations', async () => {
    expect(await visibleIds(orgB)).toEqual([ids.b]);
    expect(await visibleIds(orgA)).not.toContain(ids.none);
  });

  it('readOrganizationAuditLog(orgA) returns only org A rows', async () => {
    const entries = await readOrganizationAuditLog(orgA);
    expect(entries.map((e) => e.id)).toEqual([ids.a]);
    expect(entries[0]!.organizationId).toBe(orgA);
  });
});

describe('C.10 — the target filter: the history of one record', () => {
  const orgA = crypto.randomUUID();
  const orgB = crypto.randomUUID();
  const contact = crypto.randomUUID();
  const other = crypto.randomUUID();
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const write = async (name: string, e: Partial<AuditEvent>) => {
      ids[name] = (await writeAuditEvent(event({ category: 'crm', ...e }), { mode: 'required' }))!;
    };
    await write('created', {
      organizationId: orgA,
      action: 'crm.contact_created',
      targetType: 'crm_contact',
      targetId: contact,
    });
    await write('updated', {
      organizationId: orgA,
      action: 'crm.contact_updated',
      targetType: 'crm_contact',
      targetId: contact,
      metadata: { fields: ['phone'] },
    });
    await write('otherContact', {
      organizationId: orgA,
      action: 'crm.contact_updated',
      targetType: 'crm_contact',
      targetId: other,
    });
    // the same target id in another organization, and another target type with the same id
    await write('orgB', {
      organizationId: orgB,
      action: 'crm.contact_updated',
      targetType: 'crm_contact',
      targetId: contact,
    });
    await write('lead', {
      organizationId: orgA,
      action: 'crm.lead_updated',
      targetType: 'crm_lead',
      targetId: contact,
    });
  });

  it('only the rows of that target, of the organization in context, newest first', async () => {
    const rows = await readOrganizationAuditLog(orgA, {
      target: { type: 'crm_contact', id: contact },
    });
    expect(rows.map((r) => r.id)).toEqual([ids.updated, ids.created]);
    expect(rows[0]!.metadata).toEqual({ fields: ['phone'] });
  });

  it('with actions / category / limit / before', async () => {
    const target = { type: 'crm_contact' as const, id: contact };
    expect(
      (await readOrganizationAuditLog(orgA, { target, actions: ['crm.contact_updated'] })).map(
        (r) => r.id,
      ),
    ).toEqual([ids.updated]);
    expect(await readOrganizationAuditLog(orgA, { target, category: 'booking' })).toEqual([]);
    expect((await readOrganizationAuditLog(orgA, { target, limit: 1 })).map((r) => r.id)).toEqual([
      ids.updated,
    ]);
    // the next page goes by the cursor (microseconds + id), not by `before: createdAt` (a JS Date
    // keeps milliseconds: with both rows in the same millisecond, the older one was skipped)
    const [newest] = await readOrganizationAuditLog(orgA, { target, limit: 1 });
    expect(
      (await readOrganizationAuditLog(orgA, { target, beforeCursor: newest!.cursor })).map(
        (r) => r.id,
      ),
    ).toEqual([ids.created]);
    // the category alone: every crm row of the organization
    expect(
      (await readOrganizationAuditLog(orgA, { category: 'crm' })).map((r) => r.id).sort(),
    ).toEqual([ids.created, ids.updated, ids.otherContact, ids.lead].sort());
  });

  it('a target needs its type and its id; a malformed one is refused before the query', async () => {
    await expect(
      readOrganizationAuditLog(orgA, { target: { type: 'crm_contact', id: '' } }),
    ).rejects.toThrow(/target.id/);
    await expect(
      readOrganizationAuditLog(orgA, {
        target: { type: "crm_contact' OR '1'='1" as never, id: contact },
      }),
    ).rejects.toThrow(/target.type/);
  });

  it('the index serves the read (organization, target type, target id, time)', async () => {
    const { rows } = await adminPool.query(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'audit' AND indexname = 'audit_log_organization_id_target_idx'`,
    );
    expect(rows[0]?.indexdef).toMatch(/organization_id, target_type, target_id, created_at DESC/);
  });
});

describe('TA.8 — Founder reads everything; app_runtime cannot become audit_founder_reader', () => {
  const orgA = crypto.randomUUID();
  const marker = crypto.randomUUID();
  let ids: string[];

  beforeAll(async () => {
    ids = [
      (await writeAuditEvent(event({ organizationId: orgA, metadata: { marker } }), {
        mode: 'required',
      }))!,
      (await writeAuditEvent(event({ metadata: { marker } }), { mode: 'required' }))!,
    ];
  });

  it('founder_runtime → audit_founder_reader sees rows of any org and with org NULL', async () => {
    const seen = await inTx(founderPool, async (q) => {
      await q('SET LOCAL ROLE audit_founder_reader');
      const { rows } = await q(
        `SELECT id::text AS id FROM audit.audit_log WHERE metadata->>'marker' = $1`,
        [marker],
      );
      return rows.map((r: { id: string }) => r.id).sort();
    });
    expect(seen).toEqual([...ids].sort());
  });

  it('app_runtime → SET ROLE audit_founder_reader → refused', async () => {
    await expect(inTx(appPool, (q) => q('SET LOCAL ROLE audit_founder_reader'))).rejects.toThrow(
      /permission denied to set role/i,
    );
  });

  it('founder_runtime cannot become audit_org_reader (no cross-grant)', async () => {
    await expect(inTx(founderPool, (q) => q('SET LOCAL ROLE audit_org_reader'))).rejects.toThrow(
      /permission denied to set role/i,
    );
  });

  it('readAuditLogAsFounder returns all matching rows and writes E33 in the same transaction', async () => {
    const founderId = crypto.randomUUID();
    const entries = await readAuditLogAsFounder(founderId, { organizationId: orgA });
    expect(entries.map((e) => e.id)).toContain(ids[0]);

    const { rows } = await adminPool.query(
      `SELECT * FROM audit.audit_log WHERE action = 'founder.audit_viewed' AND founder_id = $1`,
      [founderId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].category).toBe('founder');
    expect(rows[0].actor_type).toBe('founder');
    expect(rows[0].actor_id).toBe(founderId);
    expect(rows[0].organization_id).toBe(orgA);
    expect(rows[0].metadata.resultCount).toBe(entries.length);
  });
});

describe('TA.10 — forbidden keys never reach the stored metadata', () => {
  it('password / token / code / secret / backupCodes are dropped before the write', async () => {
    const id = await writeAuditEvent(
      event({
        metadata: {
          password: 'P@ss',
          token: 'tok',
          code: '123456',
          secret: 'JBSWY3DP',
          backupCodes: ['aaaa-bbbb'],
          nested: { token: 'inner', keep: 'yes' },
          method: 'totp',
        },
      }),
      { mode: 'required' },
    );
    const row = await adminRow(id!);
    expect(row.metadata).toEqual({ nested: { keep: 'yes' }, method: 'totp' });
  });
});

describe('TA.11 — invalid input rejected by the database', () => {
  it('metadata > 8 KB → rejected', async () => {
    await expect(
      writeAuditEvent(event({ metadata: { blob: 'x'.repeat(9000) } }), { mode: 'required' }),
    ).rejects.toThrow(/exceeds 8192 bytes/);
  });

  // Lot C.0b: the Booking application has its own category (B.1, the service catalog)
  it('category booking → accepted', async () => {
    const id = await writeAuditEvent(
      event({ category: 'booking', action: AuditActions.bookingServiceCreated }),
      { mode: 'required' },
    );
    expect(id).toBeTruthy();
  });

  // Lot C.4: the ClientDesk application has its own category (CR.2, contacts and companies)
  it('category crm and the C.4 codes and targets → accepted', async () => {
    const cases: [string, string][] = [
      [AuditActions.crmContactCreated, 'crm_contact'],
      [AuditActions.crmContactUpdated, 'crm_contact'],
      [AuditActions.crmContactOwnerChanged, 'crm_contact'],
      [AuditActions.crmContactDeleted, 'crm_contact'],
      [AuditActions.crmContactRestored, 'crm_contact'],
      [AuditActions.crmCompanyCreated, 'crm_company'],
      [AuditActions.crmCompanyUpdated, 'crm_company'],
      [AuditActions.crmCompanyDeleted, 'crm_company'],
      [AuditActions.crmCompanyRestored, 'crm_company'],
      [AuditActions.crmSettingsUpdated, 'crm_settings'],
      // C.4b / CR.3–CR.4
      [AuditActions.crmCustomFieldCreated, 'crm_custom_field'],
      [AuditActions.crmCustomFieldUpdated, 'crm_custom_field'],
      [AuditActions.crmCustomFieldDeleted, 'crm_custom_field'],
      [AuditActions.crmCustomFieldRestored, 'crm_custom_field'],
      [AuditActions.crmTagCreated, 'crm_tag'],
      [AuditActions.crmTagUpdated, 'crm_tag'],
      [AuditActions.crmTagMerged, 'crm_tag'],
      [AuditActions.crmTagDeleted, 'crm_tag'],
      [AuditActions.crmContactTagged, 'crm_contact'],
      [AuditActions.crmContactUntagged, 'crm_contact'],
      [AuditActions.crmSegmentCreated, 'crm_segment'],
      [AuditActions.crmSegmentUpdated, 'crm_segment'],
      [AuditActions.crmSegmentDeleted, 'crm_segment'],
      // Lot C.5: the consent recorded / withdrawn by a team member
      [AuditActions.crmConsentRecorded, 'crm_contact'],
      [AuditActions.crmConsentWithdrawn, 'crm_contact'],
      // C.4c / CR.5–CR.9
      [AuditActions.crmContactMerged, 'crm_contact'],
      [AuditActions.crmDuplicateDismissed, 'crm_duplicate'],
      [AuditActions.crmDuplicateRestored, 'crm_duplicate'],
      [AuditActions.crmNoteCreated, 'crm_note'],
      [AuditActions.crmNoteUpdated, 'crm_note'],
      [AuditActions.crmNoteDeleted, 'crm_note'],
      [AuditActions.crmAttachmentAdded, 'crm_attachment'],
      [AuditActions.crmAttachmentDeleted, 'crm_attachment'],
      [AuditActions.crmActivityCreated, 'crm_activity'],
      [AuditActions.crmActivityUpdated, 'crm_activity'],
      [AuditActions.crmActivityDeleted, 'crm_activity'],
      [AuditActions.crmTaskCreated, 'crm_task'],
      [AuditActions.crmTaskUpdated, 'crm_task'],
      [AuditActions.crmTaskCompleted, 'crm_task'],
      [AuditActions.crmTaskDeleted, 'crm_task'],
      [AuditActions.crmLeadCreated, 'crm_lead'],
      [AuditActions.crmLeadUpdated, 'crm_lead'],
      [AuditActions.crmLeadAssigned, 'crm_lead'],
      [AuditActions.crmLeadConverted, 'crm_lead'],
      [AuditActions.crmLeadDisqualified, 'crm_lead'],
      [AuditActions.crmLeadDeleted, 'crm_lead'],
      [AuditActions.crmLeadSourceCreated, 'crm_lead_source'],
      [AuditActions.crmLeadSourceUpdated, 'crm_lead_source'],
      [AuditActions.crmLeadSourceDeleted, 'crm_lead_source'],
      [AuditActions.crmPipelineCreated, 'crm_pipeline'],
      [AuditActions.crmPipelineUpdated, 'crm_pipeline'],
      [AuditActions.crmPipelineDeleted, 'crm_pipeline'],
      [AuditActions.crmStageCreated, 'crm_stage'],
      [AuditActions.crmStageUpdated, 'crm_stage'],
      [AuditActions.crmStageDeleted, 'crm_stage'],
      [AuditActions.crmDealCreated, 'crm_deal'],
      [AuditActions.crmDealUpdated, 'crm_deal'],
      [AuditActions.crmDealStageChanged, 'crm_deal'],
      [AuditActions.crmDealWon, 'crm_deal'],
      [AuditActions.crmDealLost, 'crm_deal'],
      [AuditActions.crmDealReopened, 'crm_deal'],
      [AuditActions.crmDealDeleted, 'crm_deal'],
      [AuditActions.crmLossReasonCreated, 'crm_loss_reason'],
      [AuditActions.crmLossReasonUpdated, 'crm_loss_reason'],
      [AuditActions.crmLossReasonDeleted, 'crm_loss_reason'],
      // C.4d / CR.11
      [AuditActions.crmExported, 'crm_export'],
      [AuditActions.crmImportStarted, 'crm_import'],
      [AuditActions.crmImportCompleted, 'crm_import'],
      [AuditActions.crmImportCancelled, 'crm_import'],
      [AuditActions.crmContactAnonymized, 'crm_contact'],
      // C.4g / CR.13
      [AuditActions.crmAutomationUpdated, 'crm_automation'],
      [AuditActions.crmAutomationRan, 'crm_automation_run'],
      // C.4f
      [AuditActions.fileDeletedBySystem, 'file'],
    ];
    for (const [action, targetType] of cases) {
      const id = await writeAuditEvent(
        event({
          category: 'crm',
          action,
          targetType: targetType as never,
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0c: the B.2 codes and targets pass audit.append_event (action format, target length)
  it('the B.2 codes (members in the calendar, schedule) → accepted with their targets', async () => {
    const pairs: Array<[string, string]> = [
      [AuditActions.bookingBusinessHoursUpdated, 'booking_business_hours'],
      [AuditActions.bookingStaffAdded, 'booking_staff_member'],
      [AuditActions.bookingStaffUpdated, 'booking_staff_member'],
      [AuditActions.bookingStaffArchived, 'booking_staff_member'],
      [AuditActions.bookingStaffRestored, 'booking_staff_member'],
      [AuditActions.bookingStaffScheduleUpdated, 'booking_staff_member'],
      [AuditActions.bookingStaffTimeOffAdded, 'booking_staff_time_off'],
      [AuditActions.bookingStaffTimeOffUpdated, 'booking_staff_time_off'],
      [AuditActions.bookingStaffTimeOffArchived, 'booking_staff_time_off'],
    ];
    for (const [action, targetType] of pairs) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: targetType as never,
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0d: the B.4 codes and targets pass audit.append_event (action format, target length)
  it('the B.4 codes (appointments, blocked times, clients, rules) → accepted with their targets', async () => {
    const pairs: Array<[string, string]> = [
      [AuditActions.bookingAppointmentCreated, 'booking_appointment'],
      [AuditActions.bookingAppointmentUpdated, 'booking_appointment'],
      [AuditActions.bookingAppointmentMoved, 'booking_appointment'],
      [AuditActions.bookingAppointmentStatusChanged, 'booking_appointment'],
      [AuditActions.bookingAppointmentCancelled, 'booking_appointment'],
      [AuditActions.bookingAppointmentStatusCorrected, 'booking_appointment'],
      [AuditActions.bookingTimeBlockAdded, 'booking_time_block'],
      [AuditActions.bookingTimeBlockUpdated, 'booking_time_block'],
      [AuditActions.bookingTimeBlockArchived, 'booking_time_block'],
      [AuditActions.bookingClientCreated, 'booking_client'],
      [AuditActions.bookingClientUpdated, 'booking_client'],
      [AuditActions.bookingSettingsUpdated, 'booking_settings'],
    ];
    for (const [action, targetType] of pairs) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: targetType as never,
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0e: the B.3 codes and target pass audit.append_event (action format, target length)
  it('the B.3 codes (resources) → accepted with their target', async () => {
    for (const action of [
      AuditActions.bookingResourceCreated,
      AuditActions.bookingResourceUpdated,
      AuditActions.bookingResourceArchived,
      AuditActions.bookingResourceRestored,
    ]) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: 'booking_resource',
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0f: the B.7 codes pass audit.append_event with their target (booking_client)
  it('the B.7 codes (client card) → accepted with their target', async () => {
    for (const action of [
      AuditActions.bookingClientBlocked,
      AuditActions.bookingClientUnblocked,
      AuditActions.bookingClientMerged,
      AuditActions.bookingClientErased,
    ]) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: 'booking_client',
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0g: the B.8 codes pass audit.append_event with their targets
  it('the B.8 codes (health fields) → accepted with their targets', async () => {
    const pairs: Array<[string, string]> = [
      [AuditActions.bookingMedicalFieldCreated, 'booking_medical_field'],
      [AuditActions.bookingMedicalFieldUpdated, 'booking_medical_field'],
      [AuditActions.bookingMedicalFieldArchived, 'booking_medical_field'],
      [AuditActions.bookingMedicalConsentGiven, 'booking_client'],
      [AuditActions.bookingMedicalConsentWithdrawn, 'booking_client'],
      [AuditActions.bookingMedicalAnswersSaved, 'booking_client'],
      [AuditActions.bookingMedicalRead, 'booking_client'],
    ];
    for (const [action, targetType] of pairs) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: targetType as never,
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0h: the B.21 payment codes pass audit.append_event on the appointment
  it('the B.21 codes (payments) → accepted on booking_appointment', async () => {
    for (const action of [
      AuditActions.bookingPaymentRecorded,
      AuditActions.bookingPaymentRefunded,
    ]) {
      const id = await writeAuditEvent(
        event({
          category: 'booking',
          action,
          targetType: 'booking_appointment',
          targetId: crypto.randomUUID(),
        }),
        { mode: 'required' },
      );
      expect(id, action).toBeTruthy();
    }
  });

  // Lot C.0i: the CampaignKit category (approved 11.11.2026); the CHECK has the complete list
  it('category marketing → accepted (the complete list of categories)', async () => {
    const id = await writeAuditEvent(
      event({ category: 'marketing', action: 'marketing.settings_updated' }),
      { mode: 'required' },
    );
    expect(id).toBeTruthy();
    const { rows } = await adminPool.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conname = 'audit_log_category_check'`,
    );
    for (const c of [
      'identity',
      'organization',
      'access',
      'support',
      'founder',
      'commercial',
      'booking',
      'crm',
      'marketing',
    ]) {
      expect(rows[0]!.def, c).toContain(`'${c}'`);
    }
  });

  // Lot MK.1: the CampaignKit settings code passes audit.append_event with its target
  it('the MK.1 code (CampaignKit settings) → accepted with its target', async () => {
    const id = await writeAuditEvent(
      event({
        category: 'marketing',
        action: AuditActions.marketingSettingsUpdated,
        targetType: 'marketing_settings',
        targetId: crypto.randomUUID(),
      }),
      { mode: 'required' },
    );
    expect(id).toBeTruthy();
  });

  it('invalid category → CHECK violation', async () => {
    await expect(
      writeAuditEvent(event({ category: 'billing' as never }), { mode: 'required' }),
    ).rejects.toThrow(/audit_log_category_check/);
  });

  it('invalid outcome → CHECK violation', async () => {
    await expect(
      writeAuditEvent(event({ outcome: 'maybe' as never }), { mode: 'required' }),
    ).rejects.toThrow(/audit_log_outcome_check/);
  });

  it('invalid actor_type → CHECK violation', async () => {
    await expect(
      writeAuditEvent(event({ actorType: 'robot' as never }), { mode: 'required' }),
    ).rejects.toThrow(/audit_log_actor_type_check/);
  });

  it('malformed action → rejected', async () => {
    await expect(
      writeAuditEvent(event({ action: 'DROP TABLE' }), { mode: 'required' }),
    ).rejects.toThrow(/invalid action/);
  });

  it('best_effort never throws on the same invalid input (returns null)', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      await expect(
        writeAuditEvent(event({ outcome: 'maybe' as never }), { mode: 'best_effort' }),
      ).resolves.toBeNull();
    } finally {
      console.error = original;
    }
  });
});

describe('TA.14 — ip, user agent and request id come from the request context', () => {
  it('inside runWithRequestContext → stored on the row', async () => {
    const requestId = `req-${crypto.randomUUID()}`;
    const id = await runWithRequestContext(
      { ip: '203.0.113.9, 10.0.0.1', userAgent: 'Vitest/5 (audit)', requestId },
      () => writeAuditEvent(event(), { mode: 'required' }),
    );
    const row = await adminRow(id!);
    expect(row.ip_text).toBe('203.0.113.9');
    expect(row.user_agent).toBe('Vitest/5 (audit)');
    expect(row.request_id).toBe(requestId);
  });

  it('without a context → NULL', async () => {
    const id = await writeAuditEvent(event(), { mode: 'required' });
    const row = await adminRow(id!);
    expect(row.ip).toBeNull();
    expect(row.user_agent).toBeNull();
    expect(row.request_id).toBeNull();
  });

  it('user agent longer than 512 characters is truncated, not rejected', async () => {
    const id = await runWithRequestContext({ userAgent: 'u'.repeat(600) }, () =>
      writeAuditEvent(event(), { mode: 'required' }),
    );
    const row = await adminRow(id!);
    expect(row.user_agent).toHaveLength(512);
  });
});

describe('keyset pagination: rows of the same millisecond are neither skipped nor repeated', () => {
  const org = crypto.randomUUID();
  const written: string[] = [];

  beforeAll(async () => {
    // one transaction: the three rows get the same created_at (CURRENT_TIMESTAMP), the extreme
    // case of rows written within the same millisecond
    const client = await appPool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < 3; i++) {
        written.push(
          await appendAuditEventInTx(
            pgExecutor(client),
            event({ category: 'crm', action: 'crm.contact_updated', organizationId: org }),
          ),
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  it('reproduces the defect: `before: createdAt` (milliseconds) skips the rows of that instant', async () => {
    const [first] = await readOrganizationAuditLog(org, { limit: 1 });
    expect(first!.cursor).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z\|/);
    expect(await readOrganizationAuditLog(org, { before: first!.createdAt })).toEqual([]);
  });

  it('organization view: page by page with beforeCursor, every row once', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const rows = await readOrganizationAuditLog(org, { limit: 1, beforeCursor: cursor });
      if (rows.length === 0) break;
      seen.push(rows[0]!.id);
      cursor = rows[0]!.cursor;
    }
    expect(seen).toHaveLength(3);
    expect([...seen].sort()).toEqual([...written].sort());
    // the same order as one read of everything (created_at DESC, id DESC)
    expect(seen).toEqual((await readOrganizationAuditLog(org)).map((r) => r.id));
  });

  it('founder view: the same cursor', async () => {
    const founderId = crypto.randomUUID();
    const all = await readAuditLogAsFounder(founderId, { organizationId: org });
    expect(all.map((r) => r.id).sort()).toEqual([...written].sort());
    const next = await readAuditLogAsFounder(founderId, {
      organizationId: org,
      beforeCursor: all[0]!.cursor,
    });
    expect(next.map((r) => r.id)).toEqual(all.slice(1).map((r) => r.id));
  });

  it('a malformed cursor is refused before the query', async () => {
    await expect(readOrganizationAuditLog(org, { beforeCursor: "x' OR '1'='1" })).rejects.toThrow(
      /beforeCursor/,
    );
    await expect(
      readAuditLogAsFounder(crypto.randomUUID(), { beforeCursor: '2026-12-02T10:00:00Z|abc' }),
    ).rejects.toThrow(/beforeCursor/);
  });
});
