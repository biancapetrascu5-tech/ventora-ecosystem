-- S149 (aprobat de fondatoare pe 03.12.2026): plângerea „Nu e relevant pentru mine” și „Repornește”
-- blocat.
--   1. interaction.note: motivul opțional al plângerii (cel mult 200 de caractere), doar pentru
--      `complaint`. Îl citește doar Founder (politica growth_founder_interaction). Nu intră în
--      audit. Fără GRANT nou: growth_rw are deja INSERT pe tabel.
--   2. Plângerea se numără și la deranj, cu greutate dublă (DE DECIS S149, recomandarea
--      designului): campaign_disturbance() primește coloana `complaints`, iar
--      auto_stop_if_disturbing() numără dismissals + opt_outs + 2 × complaints. Pragul propriu al
--      plângerilor (3 afaceri în 24 h) rămâne.
--   3. growth.campaign_recent_auto_stops(uuid): ultimele două opriri automate ale unei campanii
--      (8 zile), pentru Notice-ul „Repornirea e blocată” („{first} și {second}”). Doar
--      growth_founder.

-- ── 1. Motivul plângerii ─────────────────────────────────────────────────────────────────────────
ALTER TABLE "growth"."interaction" ADD COLUMN "note" VARCHAR(200);
ALTER TABLE "growth"."interaction"
  ADD CONSTRAINT "interaction_note_check"
  CHECK ("note" IS NULL OR ("kind" = 'complaint' AND length(btrim("note")) BETWEEN 1 AND 200));

-- ── 2. Deranjul cu plângerile × 2 ───────────────────────────────────────────────────────────────
-- Tipul rezultatului se schimbă (o coloană în plus), deci DROP + CREATE; drepturile se dau din nou.
DROP FUNCTION growth.campaign_disturbance();
CREATE FUNCTION growth.campaign_disturbance()
RETURNS TABLE (
  campaign_id  UUID,
  run_since    TIMESTAMPTZ,
  impressions  BIGINT,
  dismissals   BIGINT,
  opt_outs     BIGINT,
  complaints   BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.id,
         greatest(c.activated_at, now() - INTERVAL '30 days') AS run_since,
         (SELECT count(*) FROM growth.impression i
           WHERE i.campaign_id = c.id
             AND i.shown_at >= greatest(c.activated_at, now() - INTERVAL '30 days')),
         (SELECT count(*) FROM growth.interaction x JOIN growth.impression i ON i.id = x.impression_id
           WHERE i.campaign_id = c.id AND x.kind = 'dismiss'
             AND x.created_at >= greatest(c.activated_at, now() - INTERVAL '30 days')),
         (SELECT count(*) FROM growth.interaction x JOIN growth.impression i ON i.id = x.impression_id
           WHERE i.campaign_id = c.id AND x.kind = 'opt_out'
             AND x.created_at >= greatest(c.activated_at, now() - INTERVAL '30 days')),
         (SELECT count(*) FROM growth.interaction x JOIN growth.impression i ON i.id = x.impression_id
           WHERE i.campaign_id = c.id AND x.kind = 'complaint'
             AND x.created_at >= greatest(c.activated_at, now() - INTERVAL '30 days'))
    FROM growth.campaign c
   WHERE c.status = 'active';
$$;
REVOKE ALL ON FUNCTION growth.campaign_disturbance() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION growth.campaign_disturbance() TO growth_rw, growth_founder;

CREATE OR REPLACE FUNCTION growth.auto_stop_if_disturbing(p_campaign_id UUID)
RETURNS NUMERIC
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_impressions BIGINT;
  v_disturbing  BIGINT;
  v_rate        NUMERIC;
BEGIN
  SELECT d.impressions, d.dismissals + d.opt_outs + 2 * d.complaints
    INTO v_impressions, v_disturbing
    FROM growth.campaign_disturbance() d WHERE d.campaign_id = p_campaign_id;
  IF v_impressions IS NULL OR v_impressions < 100 THEN
    RETURN NULL;
  END IF;
  v_rate := v_disturbing::numeric / v_impressions;
  IF v_rate <= 0.05 THEN
    RETURN NULL;
  END IF;
  IF NOT growth.auto_stop_campaign(p_campaign_id, 'auto_disturbance',
       format('%s / %s (%s %%)', v_disturbing, v_impressions, round(v_rate * 100, 1))) THEN
    RETURN NULL;
  END IF;
  RETURN v_rate;
END $$;

-- ── 3. Opririle recente, pentru Founder ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION growth.campaign_recent_auto_stops(p_campaign_id UUID)
RETURNS TABLE (reason VARCHAR, stopped_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.reason, s.stopped_at FROM growth.campaign_auto_stop s
   WHERE s.campaign_id = p_campaign_id AND s.stopped_at >= now() - INTERVAL '8 days'
   ORDER BY s.stopped_at DESC
   LIMIT 2;
$$;
REVOKE ALL ON FUNCTION growth.campaign_recent_auto_stops(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION growth.campaign_recent_auto_stops(UUID) TO growth_founder;
