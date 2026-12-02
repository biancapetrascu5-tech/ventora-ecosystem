-- Lot B.22b — the deposit at the online booking (BOOKING.md B.22, D-B-7, D-PN-6, D-B-6; design
-- BookingPayments + BookingDeposit, S116 b/d). On the salon's own Stripe account (B.22a, direct
-- charges): the salon is the merchant; no Ventora Systems fee during the pilot (S116-D14); the card
-- is never kept (S116-D6). Decisions of the founder (02.12.2026):
--   * a fixed amount is in the business's currency only (a service in the other currency asks a
--     deposit only with a percentage); a percentage (10–50%) is of the lowest price („de la”, a
--     range: the minimum); a free service never asks one; the fixed amount never exceeds the price;
--     below Stripe's minimum (2 lei / 0.50 EUR) no deposit is asked;
--   * the code by e-mail stays first; the right code makes the appointment „Așteaptă plata”, the
--     time held 15 minutes (S116-D5); paid → „Confirmată”, always (also with manual confirmation
--     and for „Risc ridicat”: the deposit replaces the confirmation, D-B-6); not paid in time →
--     cancelled, the time released.
--
--   deposit_settings   one row per business: on / off, fixed or percentage, all services or the
--                      chosen ones, „Risc ridicat” at any service, the refund rule (B.22c reads it)
--   service.deposit_required   the services chosen („Doar serviciile alese”)
--   deposit_checkout   one per appointment that waits for its deposit: the Stripe Checkout Session
--                      (ui_mode elements, on the salon's account) and its state; the webhook and the
--                      expiry job move it (open → paid / expired; a payment that lands after the
--                      expiry → refund_due → refunded, never kept)
--   appointment_payment  the deposit paid is a payment of the appointment (B.21), method 'card',
--                      with its Stripe PaymentIntent (unique: the same payment is written once) and
--                      no user (recorded by Stripe)

-- ── settings ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE "booking"."deposit_settings" (
  "organization_id"     UUID         NOT NULL,
  "enabled"             BOOLEAN      NOT NULL DEFAULT false,
  "kind"                VARCHAR(7)   NOT NULL DEFAULT 'fixed',
  -- in the business's currency (minor units)
  "amount_minor"        INTEGER,
  "percent"             SMALLINT,
  "scope"               VARCHAR(6)   NOT NULL DEFAULT 'all',
  "high_risk"           BOOLEAN      NOT NULL DEFAULT true,
  -- in full within the free cancellation (Setări › Reguli) | in full any time before
  "refund"              VARCHAR(6)   NOT NULL DEFAULT 'window',
  "updated_by_user_id"  UUID,
  "created_at"          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "deposit_settings_pkey" PRIMARY KEY ("organization_id"),
  CONSTRAINT "deposit_settings_kind_check" CHECK ("kind" IN ('fixed', 'percent')),
  CONSTRAINT "deposit_settings_amount_check"
    CHECK ("amount_minor" IS NULL OR "amount_minor" BETWEEN 200 AND 10000000),
  CONSTRAINT "deposit_settings_percent_check"
    CHECK ("percent" IS NULL OR "percent" BETWEEN 10 AND 50),
  CONSTRAINT "deposit_settings_value_check" CHECK (
    NOT "enabled"
    OR ("kind" = 'fixed' AND "amount_minor" IS NOT NULL)
    OR ("kind" = 'percent' AND "percent" IS NOT NULL)
  ),
  CONSTRAINT "deposit_settings_scope_check" CHECK ("scope" IN ('all', 'chosen')),
  CONSTRAINT "deposit_settings_refund_check" CHECK ("refund" IN ('window', 'before'))
);

ALTER TABLE "booking"."deposit_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_rw_deposit_settings ON "booking"."deposit_settings"
  FOR ALL TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

REVOKE ALL ON "booking"."deposit_settings" FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."deposit_settings" TO booking_rw;
GRANT UPDATE ("enabled", "kind", "amount_minor", "percent", "scope", "high_risk", "refund",
              "updated_by_user_id", "updated_at")
  ON "booking"."deposit_settings" TO booking_rw;

-- „Doar serviciile alese”
ALTER TABLE "booking"."service" ADD COLUMN "deposit_required" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("deposit_required") ON "booking"."service" TO booking_rw;

-- ── the checkout of a deposit ───────────────────────────────────────────────────────────────
CREATE TABLE "booking"."deposit_checkout" (
  "id"                    UUID         NOT NULL DEFAULT gen_random_uuid(),
  "organization_id"       UUID         NOT NULL,
  "appointment_id"        UUID         NOT NULL,
  "stripe_account_id"     VARCHAR(64)  NOT NULL,
  "checkout_session_id"   VARCHAR(255) NOT NULL,
  "amount_minor"          INTEGER      NOT NULL,
  "currency"              CHAR(3)      NOT NULL,
  -- open → paid | expired; refund_due → refunded (paid after the time ran out)
  "state"                 VARCHAR(10)  NOT NULL DEFAULT 'open',
  "payment_intent_id"     VARCHAR(255),
  "due_at"                TIMESTAMPTZ  NOT NULL,
  "settled_at"            TIMESTAMPTZ,
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "deposit_checkout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deposit_checkout_appointment_fkey" FOREIGN KEY ("organization_id", "appointment_id")
    REFERENCES "booking"."appointment" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "deposit_checkout_account_check" CHECK ("stripe_account_id" ~ '^acct_[A-Za-z0-9]+$'),
  CONSTRAINT "deposit_checkout_session_check" CHECK ("checkout_session_id" ~ '^cs_[A-Za-z0-9_]+$'),
  CONSTRAINT "deposit_checkout_amount_check" CHECK ("amount_minor" BETWEEN 1 AND 10000000),
  CONSTRAINT "deposit_checkout_currency_check" CHECK ("currency" IN ('RON', 'EUR')),
  CONSTRAINT "deposit_checkout_state_check"
    CHECK ("state" IN ('open', 'paid', 'expired', 'refund_due', 'refunded')),
  CONSTRAINT "deposit_checkout_paid_check" CHECK (
    "state" IN ('open', 'expired') OR "payment_intent_id" IS NOT NULL
  ),
  CONSTRAINT "deposit_checkout_settled_check"
    CHECK (("state" IN ('open', 'refund_due')) = ("settled_at" IS NULL))
);

-- one checkout per appointment; the webhook finds it by its session
CREATE UNIQUE INDEX "deposit_checkout_appointment_id_key"
  ON "booking"."deposit_checkout" ("appointment_id");
CREATE UNIQUE INDEX "deposit_checkout_checkout_session_id_key"
  ON "booking"."deposit_checkout" ("checkout_session_id");
-- the expiry job: the open ones past their time, the refunds still due
CREATE INDEX "deposit_checkout_due_idx"
  ON "booking"."deposit_checkout" ("due_at") WHERE "state" IN ('open', 'refund_due');

ALTER TABLE "booking"."deposit_checkout" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_rw_deposit_checkout ON "booking"."deposit_checkout"
  FOR ALL TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

REVOKE ALL ON "booking"."deposit_checkout" FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."deposit_checkout" TO booking_rw;
GRANT UPDATE ("state", "payment_intent_id", "settled_at", "updated_at")
  ON "booking"."deposit_checkout" TO booking_rw;

-- the job looks for appointments still „Așteaptă plata” after their time (few rows: a partial index)
CREATE INDEX "appointment_awaiting_payment_due_idx"
  ON "booking"."appointment" ("payment_due_at") WHERE "status" = 'awaiting_payment';

-- ── the deposit paid, as a payment of the appointment ───────────────────────────────────────
ALTER TABLE "booking"."appointment_payment" ADD COLUMN "stripe_payment_intent_id" VARCHAR(255);
CREATE UNIQUE INDEX "appointment_payment_stripe_payment_intent_id_key"
  ON "booking"."appointment_payment" ("stripe_payment_intent_id", "kind")
  WHERE "stripe_payment_intent_id" IS NOT NULL;
ALTER TABLE "booking"."appointment_payment" ALTER COLUMN "recorded_by_user_id" DROP NOT NULL;
ALTER TABLE "booking"."appointment_payment"
  ADD CONSTRAINT "appointment_payment_recorded_by_check"
  CHECK ("recorded_by_user_id" IS NOT NULL OR "stripe_payment_intent_id" IS NOT NULL);

-- ── without a session: the webhook and the expiry job ───────────────────────────────────────
-- The webhook finds the business from the checkout session (only its id), then reads and moves
-- the checkout in the business's own context, under RLS.
CREATE OR REPLACE FUNCTION booking.organization_of_deposit_checkout(p_session VARCHAR)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.organization_id FROM booking.deposit_checkout d WHERE d.checkout_session_id = p_session;
$$;

-- The job: what to settle, only ids — the checkouts open past their time, the refunds due, and an
-- appointment still „Așteaptă plata” 5 minutes after its time without a checkout (the session was
-- never written: a failure between Stripe and the database), so no time stays held forever.
CREATE OR REPLACE FUNCTION booking.deposit_checkouts_due(p_limit INTEGER)
RETURNS TABLE (organization_id UUID, checkout_id UUID, appointment_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  (SELECT d.organization_id, d.id, d.appointment_id FROM booking.deposit_checkout d
    WHERE (d.state = 'open' AND d.due_at <= now()) OR d.state = 'refund_due'
    ORDER BY d.due_at
    LIMIT LEAST(GREATEST(p_limit, 1), 500))
  UNION ALL
  (SELECT a.organization_id, NULL::uuid, a.id FROM booking.appointment a
    WHERE a.status = 'awaiting_payment' AND a.payment_due_at <= now() - interval '5 minutes'
      AND NOT EXISTS (SELECT 1 FROM booking.deposit_checkout d WHERE d.appointment_id = a.id)
    ORDER BY a.payment_due_at
    LIMIT LEAST(GREATEST(p_limit, 1), 500));
$$;

REVOKE ALL ON FUNCTION booking.organization_of_deposit_checkout(VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION booking.deposit_checkouts_due(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION booking.organization_of_deposit_checkout(VARCHAR) TO booking_rw;
GRANT EXECUTE ON FUNCTION booking.deposit_checkouts_due(INTEGER) TO booking_rw;
