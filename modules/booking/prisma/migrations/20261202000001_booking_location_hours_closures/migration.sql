-- Lot B.10b (BookingLocations S150, BookingClosures S150; decisions of the founder, 02.12.2026):
--
--   location_schedule → per location, „La fel ca programul afacerii” (own_hours = false, the
--                       default; no row = the same) or its own week (own_hours = true)
--   location_hours    → the location's own week: 7 rows, one interval a day, the same shape and
--                       checks as business_hours; read only while own_hours is on, kept when it is
--                       turned off (turned on again, the week comes back)
--   closure           → the days off of the business (location_id NULL, „Toată afacerea”) or of one
--                       location: a range of local dates, with an optional reason (at most 60
--                       characters) that the clients see („Închis” and the reason)
--
-- The rule (S150): on a day off nothing can be booked, neither online nor from the Hub (calendar,
-- „Programare nouă”); the appointments already there are not cancelled (the screen warns). A
-- location's days off are added on top of its week. The location ids are checked through the
-- organizations contract (getActiveLocation, ARCHITECTURE §6.4 b): no FK across the schemas.
--
-- Additive: three new tables, RLS, explicit grants; no DELETE (a day off is archived, a location's
-- week is never removed). No personal data (erase_client is unchanged). The audit uses the existing
-- actions: booking.business_hours_updated (the location's week) and booking.settings_updated (the
-- days off), so no new audit code.

-- CreateTable
CREATE TABLE "booking"."location_schedule" (
  "organization_id"    UUID        NOT NULL,
  "location_id"        UUID        NOT NULL,
  "own_hours"          BOOLEAN     NOT NULL DEFAULT false,
  "updated_by_user_id" UUID        NOT NULL,
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "location_schedule_pkey" PRIMARY KEY ("organization_id", "location_id")
);

-- CreateTable
CREATE TABLE "booking"."location_hours" (
  "organization_id"    UUID        NOT NULL,
  "location_id"        UUID        NOT NULL,
  -- ISO: 1 = Monday … 7 = Sunday
  "weekday"            SMALLINT    NOT NULL,
  "is_open"            BOOLEAN     NOT NULL,
  "opens_at_min"       SMALLINT,
  "closes_at_min"      SMALLINT,
  "updated_by_user_id" UUID        NOT NULL,
  "created_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "location_hours_pkey" PRIMARY KEY ("organization_id", "location_id", "weekday"),
  CONSTRAINT "location_hours_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7),
  CONSTRAINT "location_hours_interval_check" CHECK (
    (NOT "is_open" AND "opens_at_min" IS NULL AND "closes_at_min" IS NULL)
    OR ("is_open" AND "opens_at_min" IS NOT NULL AND "closes_at_min" IS NOT NULL
        AND "opens_at_min" >= 0 AND "opens_at_min" < "closes_at_min" AND "closes_at_min" <= 1440
        AND "opens_at_min" % 5 = 0 AND "closes_at_min" % 5 = 0)
  )
);

-- CreateTable
CREATE TABLE "booking"."closure" (
  "id"                  UUID        NOT NULL,
  "organization_id"     UUID        NOT NULL,
  -- NULL = „Toată afacerea”
  "location_id"         UUID,
  "starts_on"           DATE        NOT NULL,
  -- inclusive („Până la (inclusiv)”)
  "ends_on"             DATE        NOT NULL,
  "reason"              VARCHAR(60),
  "archived_at"         TIMESTAMPTZ,
  "archived_by_user_id" UUID,
  "created_by_user_id"  UUID        NOT NULL,
  "created_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "closure_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "closure_range_check" CHECK ("ends_on" >= "starts_on" AND "ends_on" - "starts_on" <= 366),
  CONSTRAINT "closure_reason_check" CHECK ("reason" IS NULL OR length(btrim("reason")) > 0),
  CONSTRAINT "closure_archived_check" CHECK (("archived_at" IS NULL) = ("archived_by_user_id" IS NULL))
);

-- the days off that touch a range of dates (the free slots, the bookings, the public page)
CREATE INDEX "closure_organization_id_dates_idx"
  ON "booking"."closure"("organization_id", "starts_on", "ends_on")
  WHERE "archived_at" IS NULL;

CREATE TRIGGER location_schedule_touch
  BEFORE UPDATE ON "booking"."location_schedule"
  FOR EACH ROW EXECUTE FUNCTION booking.touch_updated_at();
CREATE TRIGGER location_hours_touch
  BEFORE UPDATE ON "booking"."location_hours"
  FOR EACH ROW EXECUTE FUNCTION booking.touch_updated_at();
CREATE TRIGGER closure_touch
  BEFORE UPDATE ON "booking"."closure"
  FOR EACH ROW EXECUTE FUNCTION booking.touch_updated_at();

-- RLS (D-SEC-1): USING + WITH CHECK on app.organization_id
ALTER TABLE "booking"."location_schedule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "booking"."location_hours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "booking"."closure" ENABLE ROW LEVEL SECURITY;

CREATE POLICY booking_rw_location_schedule ON "booking"."location_schedule"
  TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY booking_rw_location_hours ON "booking"."location_hours"
  TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);
CREATE POLICY booking_rw_closure ON "booking"."closure"
  TO booking_rw
  USING (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.organization_id', true), '')::uuid);

-- Grants: explicit per table and per column; no DELETE, no TRUNCATE; never an UPDATE of id /
-- organization_id / location_id of a week / weekday / created_*.
REVOKE ALL ON "booking"."location_schedule", "booking"."location_hours", "booking"."closure"
  FROM PUBLIC;
GRANT SELECT, INSERT ON "booking"."location_schedule", "booking"."location_hours",
                        "booking"."closure" TO booking_rw;
GRANT UPDATE ("own_hours", "updated_by_user_id", "updated_at")
  ON "booking"."location_schedule" TO booking_rw;
GRANT UPDATE ("is_open", "opens_at_min", "closes_at_min", "updated_by_user_id", "updated_at")
  ON "booking"."location_hours" TO booking_rw;
GRANT UPDATE ("location_id", "starts_on", "ends_on", "reason", "archived_at", "archived_by_user_id",
              "updated_at")
  ON "booking"."closure" TO booking_rw;
