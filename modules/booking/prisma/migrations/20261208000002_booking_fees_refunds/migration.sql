-- Lot B.22c — the refunds of the deposit and the late-cancellation / no-show fees (BOOKING.md B.22,
-- D-B-7, §7.1d; design BookingPayments, BookingMoney, S116 d, S127). On the salon's own Stripe
-- account (B.22a, direct charges); the card is never kept (S116-D6): a fee is taken from the deposit
-- or left as a balance, never charged to a card. Decisions of the founder (02.12.2026):
--   * two fees, each on / off, a fixed amount (the business's currency) or a percentage of the
--     price, never above the price;
--   * the salon cancels → everything paid online back, in full, automatically; the client cancels
--     within the rule of the deposit (window | before) → in full;
--   * the client cancels late with a deposit paid → the deposit is kept up to the fee (the whole
--     deposit when the fee is off: the policy shown to the client); the part above the fee goes
--     back automatically; the rest of a fee above the deposit is a balance only if the team says so;
--   * „Nu a venit”: the team takes the fee (from the deposit, the rest as a balance; the part of the
--     deposit above the fee back) or no fee (the deposit back in full);
--   * „Rambursează…” on a payment made online goes back to the card through Stripe.
--
--   fee_settings      one row per business: the two fees
--   appointment_fee   a fee on a cancelled / „Nu a venit” appointment (insert only); what is due on
--                     such an appointment is the sum of its fees, not the price
--   stripe_refund     a refund to the card waiting for Stripe, written in the transaction of the
--                     cancellation / the choice / „Rambursează…”, sent after it (and by the job
--                     booking.deposit-expiry until it goes): pending → done (the refund of the
--                     appointment written, with its Stripe refund) | failed
--   appointment_payment.stripe_refund_id   a refund made through Stripe (no user when automatic)
--
-- The team's note of „Rambursează…” is written only on the refund of the appointment (B.21, cleared
-- by booking.erase_client); the waiting row keeps no text.

-- ── the fees ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE "booking"."fee_settings" (
  "organization_id"       UUID         NOT NULL,
  "late_enabled"          BOOLEAN      NOT NULL DEFAULT false,
  "late_kind"             VARCHAR(7)   NOT NULL DEFAULT 'fixed',
  "late_amount_minor"     INTEGER,
  "late_percent"          SMALLINT,
  "no_show_enabled"       BOOLEAN      NOT NULL DEFAULT false,
  "no_show_kind"          VARCHAR(7)   NOT NULL DEFAULT 'fixed',
  "no_show_amount_minor"  INTEGER,
  "no_show_percent"       SMALLINT,
  -- the business's currency when saved: the one of the fixed amounts
  "currency"              CHAR(3)      NOT NULL,
  "updated_by_user_id"    UUID,
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "fee_settings_pkey" PRIMARY KEY ("organization_id"),
  CONSTRAINT "fee_settings_kind_check"
    CHECK ("late_kind" IN ('fixed', 'percent') AND "no_show_kind" IN ('fixed', 'percent')),
  CONSTRAINT "fee_settings_amount_check" CHECK (
    ("late_amount_minor" IS NULL OR "late_amount_minor" BETWEEN 100 AND 10000000)
    AND ("no_show_amount_minor" IS NULL OR "no_show_amount_minor" BETWEEN 100 AND 10000000)
  ),
  CONSTRAINT "fee_settings_percent_check" CHECK (
    ("late_percent" IS NULL OR "late_percent" BETWEEN 10 AND 100)
    AND ("no_show_percent" IS NULL OR "no_show_percent" BETWEEN 10 AND 100)
  ),
  CONSTRAINT "fee_settings_late_value_check" CHECK (
    NOT "late_enabled"
    OR ("late_kind" = 'fixed' AND "late_amount_minor" IS NOT NULL)
    OR ("late_kind" = 'percent' AND "late_percent" IS NOT NULL)
  ),
  CONSTRAINT "fee_settings_no_show_value_check" CHECK (
    NOT "no_show_enabled"
    OR ("no_show_kind" = 'fixed' AND "no_show_amount_minor" IS NOT NULL)
    OR ("no_show_kind" = 'percent' AND "no_show_percent" IS NOT NULL)
  ),
  CONSTRAINT "fee_settings_currency_check" CHECK ("currency" IN ('RON', 'EUR'))
);

ALTER TABLE "booking"."fee_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_rw_fee_settings ON "booking"."fee_settings"
  FOR ALL TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

REVOKE ALL ON "booking"."fee_settings" FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."fee_settings" TO booking_rw;
GRANT UPDATE ("late_enabled", "late_kind", "late_amount_minor", "late_percent", "no_show_enabled",
              "no_show_kind", "no_show_amount_minor", "no_show_percent", "currency",
              "updated_by_user_id", "updated_at")
  ON "booking"."fee_settings" TO booking_rw;

-- ── a fee on an appointment ─────────────────────────────────────────────────────────────────
CREATE TABLE "booking"."appointment_fee" (
  "id"                   UUID         NOT NULL,
  "organization_id"      UUID         NOT NULL,
  "appointment_id"       UUID         NOT NULL,
  "client_id"            UUID         NOT NULL,
  "kind"                 VARCHAR(11)  NOT NULL,
  "amount_minor"         INTEGER      NOT NULL,
  "currency"             CHAR(3)      NOT NULL,
  -- NULL: kept from the deposit by the rule, at the client's late cancellation
  "created_by_user_id"   UUID,
  "created_at"           TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "appointment_fee_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "appointment_fee_appointment_fkey" FOREIGN KEY ("organization_id", "appointment_id")
    REFERENCES "booking"."appointment" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "appointment_fee_client_fkey" FOREIGN KEY ("organization_id", "client_id")
    REFERENCES "booking"."client" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "appointment_fee_kind_check" CHECK ("kind" IN ('late_cancel', 'no_show')),
  CONSTRAINT "appointment_fee_amount_check" CHECK ("amount_minor" BETWEEN 1 AND 10000000),
  CONSTRAINT "appointment_fee_currency_check" CHECK ("currency" IN ('RON', 'EUR'))
);

CREATE INDEX "appointment_fee_appointment_id_idx" ON "booking"."appointment_fee" ("appointment_id");
CREATE INDEX "appointment_fee_client_id_idx" ON "booking"."appointment_fee" ("client_id");

ALTER TABLE "booking"."appointment_fee" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_rw_appointment_fee ON "booking"."appointment_fee"
  FOR ALL TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

-- insert only: a fee is never changed (a mistake is corrected with a refund)
REVOKE ALL ON "booking"."appointment_fee" FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."appointment_fee" TO booking_rw;

-- ── the refunds through Stripe ──────────────────────────────────────────────────────────────
ALTER TABLE "booking"."appointment_payment" ADD COLUMN "stripe_refund_id" VARCHAR(255);
CREATE UNIQUE INDEX "appointment_payment_stripe_refund_id_key"
  ON "booking"."appointment_payment" ("stripe_refund_id") WHERE "stripe_refund_id" IS NOT NULL;
ALTER TABLE "booking"."appointment_payment" DROP CONSTRAINT "appointment_payment_recorded_by_check";
ALTER TABLE "booking"."appointment_payment"
  ADD CONSTRAINT "appointment_payment_recorded_by_check" CHECK (
    "recorded_by_user_id" IS NOT NULL
    OR "stripe_payment_intent_id" IS NOT NULL
    OR "stripe_refund_id" IS NOT NULL
  );
ALTER TABLE "booking"."appointment_payment"
  ADD CONSTRAINT "appointment_payment_stripe_refund_check"
  CHECK ("stripe_refund_id" IS NULL OR ("kind" = 'refund' AND "stripe_refund_id" ~ '^re_[A-Za-z0-9_]+$'));

CREATE TABLE "booking"."stripe_refund" (
  "id"                    UUID         NOT NULL,
  "organization_id"       UUID         NOT NULL,
  "appointment_id"        UUID         NOT NULL,
  -- the payment made online that is refunded
  "payment_id"            UUID         NOT NULL,
  "stripe_account_id"     VARCHAR(64)  NOT NULL,
  "payment_intent_id"     VARCHAR(255) NOT NULL,
  "amount_minor"          INTEGER      NOT NULL,
  "currency"              CHAR(3)      NOT NULL,
  "reason"                VARCHAR(16)  NOT NULL,
  -- NULL: by the rule (a cancellation, the part above a fee)
  "requested_by_user_id"  UUID,
  "state"                 VARCHAR(8)   NOT NULL DEFAULT 'pending',
  "attempts"              SMALLINT     NOT NULL DEFAULT 0,
  "stripe_refund_id"      VARCHAR(255),
  "refund_payment_id"     UUID,
  "settled_at"            TIMESTAMPTZ,
  "created_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  "updated_at"            TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT "stripe_refund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stripe_refund_appointment_fkey" FOREIGN KEY ("organization_id", "appointment_id")
    REFERENCES "booking"."appointment" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "stripe_refund_payment_fkey" FOREIGN KEY ("organization_id", "payment_id")
    REFERENCES "booking"."appointment_payment" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "stripe_refund_refund_payment_fkey" FOREIGN KEY ("organization_id", "refund_payment_id")
    REFERENCES "booking"."appointment_payment" ("organization_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "stripe_refund_account_check" CHECK ("stripe_account_id" ~ '^acct_[A-Za-z0-9]+$'),
  CONSTRAINT "stripe_refund_amount_check" CHECK ("amount_minor" BETWEEN 1 AND 10000000),
  CONSTRAINT "stripe_refund_currency_check" CHECK ("currency" IN ('RON', 'EUR')),
  CONSTRAINT "stripe_refund_reason_check" CHECK (
    "reason" IN ('salon_cancel', 'client_cancel', 'fee_excess', 'no_fee', 'manual')
  ),
  CONSTRAINT "stripe_refund_state_check" CHECK ("state" IN ('pending', 'done', 'failed')),
  CONSTRAINT "stripe_refund_attempts_check" CHECK ("attempts" BETWEEN 0 AND 100),
  CONSTRAINT "stripe_refund_done_check" CHECK (
    ("state" = 'done') = ("stripe_refund_id" IS NOT NULL AND "refund_payment_id" IS NOT NULL)
  ),
  CONSTRAINT "stripe_refund_settled_check" CHECK (("state" = 'pending') = ("settled_at" IS NULL))
);

CREATE INDEX "stripe_refund_appointment_id_idx" ON "booking"."stripe_refund" ("appointment_id");
-- the job: the refunds still waiting (few rows: a partial index)
CREATE INDEX "stripe_refund_pending_idx"
  ON "booking"."stripe_refund" ("created_at") WHERE "state" = 'pending';

ALTER TABLE "booking"."stripe_refund" ENABLE ROW LEVEL SECURITY;
CREATE POLICY booking_rw_stripe_refund ON "booking"."stripe_refund"
  FOR ALL TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

REVOKE ALL ON "booking"."stripe_refund" FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."stripe_refund" TO booking_rw;
GRANT UPDATE ("state", "attempts", "stripe_refund_id", "refund_payment_id", "settled_at", "updated_at")
  ON "booking"."stripe_refund" TO booking_rw;

-- The job (no session): the refunds still waiting, only ids; each is then sent and written in the
-- business's own context, under RLS.
CREATE OR REPLACE FUNCTION booking.stripe_refunds_due(p_limit INTEGER)
RETURNS TABLE (organization_id UUID, refund_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.organization_id, r.id FROM booking.stripe_refund r
   WHERE r.state = 'pending'
   ORDER BY r.created_at
   LIMIT LEAST(GREATEST(p_limit, 1), 500);
$$;

REVOKE ALL ON FUNCTION booking.stripe_refunds_due(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION booking.stripe_refunds_due(INTEGER) TO booking_rw;
