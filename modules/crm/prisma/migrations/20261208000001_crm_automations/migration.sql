-- Lot CR.13a — the predefined automations of ClientDesk (D-WF-6: business settings, switched on,
-- off and configured by the business, outside the workflow engine; design S133). SQL approved by
-- the founder on 08.12.2026: two tables, RLS on the organization, no new role; the run history is
-- kept (no retention job), the runs are never changed or deleted.
--
-- crm.automation_setting: one row per business and automation (created when first switched on);
--   `settings` is checked on the server, per code (the rotation members, the hours / days, the
--   tag and segment the automation keeps, when it was switched on: it applies from then on).
-- crm.automation_run: one row per run (done / skipped / failed, a reason code, never personal
--   data), idempotent on a deterministic key (code + subject + window).
-- crm.automation_due: the businesses that have an automation switched on, for the jobs
--   (SECURITY DEFINER, only ids and settings, as crm.bin_expired_contacts / import_jobs_due).

CREATE TABLE "crm"."automation_setting" (
  "organization_id" UUID         NOT NULL,
  "code"            VARCHAR(40)  NOT NULL,
  "enabled"         BOOLEAN      NOT NULL DEFAULT false,
  "settings"        JSONB        NOT NULL DEFAULT '{}'::jsonb,
  "updated_by"      UUID,
  "updated_at"      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "automation_setting_pkey" PRIMARY KEY ("organization_id", "code"),
  CONSTRAINT "automation_setting_code_check" CHECK ("code" IN ('lead_round_robin', 'lead_no_reply',
    'deal_stuck', 'deal_won', 'client_inactive', 'site_form')),
  CONSTRAINT "automation_setting_settings_check" CHECK (jsonb_typeof("settings") = 'object')
);

CREATE TABLE "crm"."automation_run" (
  "id"              UUID         NOT NULL,
  "organization_id" UUID         NOT NULL,
  "code"            VARCHAR(40)  NOT NULL,
  "subject_type"    VARCHAR(16)  NOT NULL,
  "subject_id"      UUID         NOT NULL,
  "result"          VARCHAR(8)   NOT NULL,
  "reason"          VARCHAR(40),
  "idempotency_key" VARCHAR(128) NOT NULL,
  "created_at"      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "automation_run_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "automation_run_code_check" CHECK ("code" IN ('lead_round_robin', 'lead_no_reply',
    'deal_stuck', 'deal_won', 'client_inactive', 'site_form')),
  CONSTRAINT "automation_run_subject_check" CHECK ("subject_type" IN ('lead', 'deal', 'contact')),
  CONSTRAINT "automation_run_result_check" CHECK ("result" IN ('done', 'skipped', 'failed')),
  CONSTRAINT "automation_run_reason_check" CHECK ("reason" IS NULL OR "reason" ~ '^[a-z_]{1,40}$')
);

CREATE UNIQUE INDEX "automation_run_idempotency_key" ON "crm"."automation_run" ("idempotency_key");
CREATE INDEX "automation_run_org_created_idx"
  ON "crm"."automation_run" ("organization_id", "created_at" DESC);
CREATE INDEX "automation_run_org_code_idx"
  ON "crm"."automation_run" ("organization_id", "code", "created_at" DESC);

-- RLS (D-SEC-1): USING + WITH CHECK on app.organization_id
ALTER TABLE "crm"."automation_setting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "crm"."automation_run" ENABLE ROW LEVEL SECURITY;

CREATE POLICY crm_rw_automation_setting ON "crm"."automation_setting"
  TO crm_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

CREATE POLICY crm_rw_automation_run ON "crm"."automation_run"
  TO crm_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

-- Grants: only crm_rw. No DELETE anywhere; a run is never changed.
GRANT SELECT, INSERT ON "crm"."automation_setting" TO crm_rw;
GRANT UPDATE ("enabled", "settings", "updated_by", "updated_at") ON "crm"."automation_setting" TO crm_rw;
GRANT SELECT, INSERT ON "crm"."automation_run" TO crm_rw;

-- the businesses with an automation switched on (ids and settings only), for the jobs
CREATE OR REPLACE FUNCTION crm.automation_due(p_code VARCHAR)
RETURNS TABLE (organization_id UUID, settings JSONB)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT s.organization_id, s.settings
    FROM crm.automation_setting s
   WHERE s.code = p_code AND s.enabled
   ORDER BY s.organization_id;
$$;

REVOKE ALL ON FUNCTION crm.automation_due(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crm.automation_due(VARCHAR) TO crm_rw;
