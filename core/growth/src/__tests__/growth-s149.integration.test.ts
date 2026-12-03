import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import {
  closeGrowthPools,
  recordInteraction,
  syncPlacements,
  withAppJobTx,
  withFounderTx,
} from '../index';

// S149 (deciziile fondatoarei din 03.12.2026):
//   - plângerea „Nu e relevant pentru mine” are un motiv opțional (cel mult 200 de caractere),
//     doar pe `complaint`;
//   - plângerea se numără și la deranj, de două ori (dismissals + opt_outs + 2 × complaints);
//   - Founder citește ultimele două opriri automate ale campaniei (Notice-ul „Repornirea e
//     blocată”), printr-o funcție doar a lui.

const adminPool = new Pool({ connectionString: process.env.DIRECT_URL, max: 2 });
let admin: PoolClient;
const q = async (sql: string, params: unknown[] = []) => (await admin.query(sql, params)).rows;
const newUuid = () => crypto.randomUUID();
const RUN = newUuid().slice(0, 8);
const APP = `s${RUN}`;
const SLOT = `${APP}.today.aside`;
const FOUNDER = newUuid();

async function offer(code: string): Promise<string> {
  const id = newUuid();
  await q(
    `INSERT INTO growth.offer (id, code, type, application_id, created_by_founder_id)
     VALUES ($1, $2, 'app_activation', 'marketing', $3)`,
    [id, `${code}-${RUN}`, FOUNDER],
  );
  await q(
    `INSERT INTO growth.offer_text (offer_id, locale, title, body, status, approved_by_founder_id,
       updated_by_founder_id) VALUES ($1, 'ro', 'S149', 'x', 'approved', $2, $2)`,
    [id, FOUNDER],
  );
  await q(`UPDATE growth.offer SET status = 'published' WHERE id = $1`, [id]);
  return id;
}

async function campaign(name: string, offerId: string): Promise<string> {
  const id = newUuid();
  await q(
    `INSERT INTO growth.campaign (id, name, offer_id, mode, starts_at, ends_at, rule,
       created_by_founder_id)
     VALUES ($1, $2, $3, 'scheduled', now() - interval '1 day', now() + interval '30 days', $4, $5)`,
    [
      id,
      name,
      offerId,
      JSON.stringify({
        match: 'all',
        rules: [{ criterion: 'user.role', operator: 'is', value: 'owner' }],
      }),
      FOUNDER,
    ],
  );
  await q(`INSERT INTO growth.campaign_slot (campaign_id, slot_id) VALUES ($1, $2)`, [id, SLOT]);
  await q(`UPDATE growth.campaign SET status = 'active' WHERE id = $1`, [id]);
  return id;
}

/** `n` impressions of the campaign, each in its own business; returns their ids. */
async function impressions(campaignId: string, offerId: string, n: number) {
  return (await q(
    `INSERT INTO growth.impression (id, organization_id, user_id, campaign_id, offer_id, slot_id,
       locale, proactive, audience_role)
     SELECT gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $1, $2, $3, 'ro', true, 'buyer'
       FROM generate_series(1, $4::int)
     RETURNING id, organization_id, user_id`,
    [campaignId, offerId, SLOT, n],
  )) as Array<{ id: string; organization_id: string; user_id: string }>;
}

const interact = (
  imp: { id: string; organization_id: string; user_id: string },
  kind: string,
  note: string | null = null,
) =>
  q(
    `INSERT INTO growth.interaction (id, organization_id, user_id, impression_id, kind,
       idempotency_key, note) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`,
    [imp.organization_id, imp.user_id, imp.id, kind, `${kind}-${newUuid()}`, note],
  );

const status = async (id: string) =>
  (await q(`SELECT status, stop_reason FROM growth.campaign WHERE id = $1`, [id]))[0];

beforeAll(async () => {
  admin = await adminPool.connect();
  await syncPlacements(admin, [
    { applicationId: APP, placements: [{ id: SLOT, kind: 'card', critical: false }] },
  ]);
});

afterAll(async () => {
  admin?.release();
  await adminPool.end();
  await closeGrowthPools();
});

describe('S149 — the reason of a complaint', () => {
  it('a complaint keeps its reason; no other interaction has one; 1–200 characters', async () => {
    const o = await offer('note');
    const c = await campaign('Motivul', o);
    const [a, b, d, e] = await impressions(c, o, 4);
    await interact(a!, 'complaint', 'Avem un singur angajat.');
    await interact(b!, 'complaint'); // without a reason
    expect(
      (await q(`SELECT note FROM growth.interaction WHERE impression_id = $1`, [a!.id]))[0],
    ).toEqual({ note: 'Avem un singur angajat.' });
    await expect(interact(d!, 'dismiss', 'nu')).rejects.toMatchObject({ code: '23514' });
    await expect(interact(d!, 'complaint', '   ')).rejects.toMatchObject({ code: '23514' });
    await expect(interact(e!, 'complaint', 'x'.repeat(201))).rejects.toMatchObject({
      code: '22001',
    });
  });

  it('recordInteraction refuses a reason on anything but a complaint, and one over 200', async () => {
    const base = {
      organizationId: newUuid(),
      userId: newUuid(),
      contentId: newUuid(),
      idempotencyKey: `k-${newUuid()}`,
    };
    await expect(recordInteraction({ ...base, kind: 'dismiss', note: 'nu' })).rejects.toThrow(
      /note/,
    );
    await expect(
      recordInteraction({ ...base, kind: 'complaint', note: 'x'.repeat(201) }),
    ).rejects.toThrow(/note/);
  });
});

describe('S149 — a complaint counts twice in the disturbance', () => {
  const disturbing = (id: string) =>
    withAppJobTx((cl) => cl.query(`SELECT growth.auto_stop_if_disturbing($1) AS v`, [id]));

  it('3 dismissals in 100 impressions (3 %) do not stop; 3 complaints (6 %) do', async () => {
    const o1 = await offer('d1');
    const calm = await campaign('Trei refuzuri', o1);
    const i1 = await impressions(calm, o1, 100);
    for (const imp of i1.slice(0, 3)) await interact(imp, 'dismiss');
    expect((await disturbing(calm)).rows[0].v).toBeNull();
    expect((await status(calm)).status).toBe('active');

    const o2 = await offer('d2');
    const loud = await campaign('Trei plângeri', o2);
    const i2 = await impressions(loud, o2, 100);
    for (const imp of i2.slice(0, 3)) await interact(imp, 'complaint');
    const d = (
      await withFounderTx(null, (cl) =>
        cl.query(`SELECT * FROM growth.campaign_disturbance() WHERE campaign_id = $1`, [loud]),
      )
    ).rows[0];
    expect(Number(d.complaints)).toBe(3);
    expect(Number((await disturbing(loud)).rows[0].v)).toBeCloseTo(0.06, 5);
    expect(await status(loud)).toEqual({ status: 'stopped', stop_reason: 'auto_disturbance' });
  });
});

describe('S149 — the recent automatic stops, for Founder only', () => {
  const stopForError = (id: string) =>
    withAppJobTx((cl) => cl.query(`SELECT growth.auto_stop_for_error($1, 'plan_missing')`, [id]));
  const restart = (id: string) =>
    withFounderTx(null, (cl) =>
      cl.query(`UPDATE growth.campaign SET status = 'active' WHERE id = $1`, [id]),
    );

  it('the two stops of a blocked campaign, newest first, with the block until', async () => {
    const o = await offer('rs');
    const c = await campaign('Blocată', o);
    await stopForError(c);
    await q(
      `UPDATE growth.campaign_auto_stop SET stopped_at = stopped_at - interval '6 days'
        WHERE campaign_id = $1`,
      [c],
    );
    await restart(c);
    await stopForError(c);
    const rows = await withFounderTx(
      null,
      async (cl) => {
        const until = (await cl.query(`SELECT growth.campaign_restart_blocked_until($1) AS u`, [c]))
          .rows[0].u as Date;
        const stops = (
          await cl.query(`SELECT reason, stopped_at FROM growth.campaign_recent_auto_stops($1)`, [
            c,
          ])
        ).rows as Array<{ reason: string; stopped_at: Date }>;
        return { until, stops };
      },
      true,
    );
    expect(rows.stops).toHaveLength(2);
    expect(rows.stops.map((s) => s.reason)).toEqual(['auto_error', 'auto_error']);
    expect(rows.stops[0]!.stopped_at.getTime()).toBeGreaterThan(
      rows.stops[1]!.stopped_at.getTime(),
    );
    expect(rows.until.getTime() - rows.stops[0]!.stopped_at.getTime()).toBe(24 * 3600 * 1000);
  });

  it('only growth_founder executes it; not the Hub role, not PUBLIC; SECURITY DEFINER', async () => {
    await expect(
      withAppJobTx((cl) =>
        cl.query(`SELECT * FROM growth.campaign_recent_auto_stops($1)`, [newUuid()]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const [f] = await q(
      `SELECT p.prosecdef,
              has_function_privilege('growth_founder', p.oid, 'EXECUTE') AS founder,
              has_function_privilege('growth_rw', p.oid, 'EXECUTE') AS rw,
              coalesce(array_to_string(p.proacl, ','), '') AS acl
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'growth' AND p.proname = 'campaign_recent_auto_stops'`,
    );
    expect(f).toMatchObject({ prosecdef: true, founder: true, rw: false });
    expect(f.acl).not.toMatch(/(^|,)=X/);
  });
});
