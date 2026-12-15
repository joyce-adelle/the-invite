-- Many events in one app (docs/plans/stage-2-multi-event.md, PR 1).
--
-- Every host, table, guest, help request and door count gets an event_id, and
-- the foreign keys between them include it, so the database refuses a guest
-- seated at another event's table or invited by another event's host.
--
-- Existing data becomes event #1 ("Ìyá Òpékè @ 80", which is over: ARCHIVED).
-- A database with no hosts and no event settings (a fresh install) gets no
-- event #1. Run it on a restored copy of production before the real thing.

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL,
    "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
    "max_tables" INTEGER NOT NULL,
    "seats_per_table" INTEGER NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "events_slug_key" ON "events"("slug");

-- Constraints Prisma's schema language can't express (kept in sync by hand).
ALTER TABLE "events" ADD CONSTRAINT "events_slug_format"
  CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 60);
ALTER TABLE "events" ADD CONSTRAINT "events_positive"
  CHECK ("max_tables" > 0 AND "seats_per_table" > 0);
ALTER TABLE "events" ADD CONSTRAINT "events_name_not_blank" CHECK (btrim("name") <> '');

-- Event #1, from what is already here. Its id is fixed so this file is the
-- only place it is decided.
INSERT INTO "events" ("id", "slug", "name", "time_zone", "status", "max_tables", "seats_per_table", "email_enabled", "updated_at")
SELECT
  '00000000-0000-4000-8000-000000000001',
  'iya-opeke-80',
  'Ìyá Òpékè @ 80',
  'Africa/Lagos',
  'ARCHIVED',
  COALESCE((SELECT "max_tables" FROM "event_settings" WHERE "id" = 1), 80),
  COALESCE((SELECT "seats_per_table" FROM "event_settings" WHERE "id" = 1), 10),
  true,
  CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "hosts") OR EXISTS (SELECT 1 FROM "event_settings");

-- The old foreign keys point at single columns that are about to stop being unique.
ALTER TABLE "guests" DROP CONSTRAINT "guests_invited_by_fkey";
ALTER TABLE "guests" DROP CONSTRAINT "guests_table_number_fkey";
ALTER TABLE "physical_arrivals" DROP CONSTRAINT "physical_arrivals_table_number_fkey";
ALTER TABLE "tables" DROP CONSTRAINT "tables_host_id_fkey";

-- Add event_id everywhere, fill it with event #1, then require it.
ALTER TABLE "hosts" ADD COLUMN "event_id" UUID, ADD COLUMN "slug" TEXT;
ALTER TABLE "tables" ADD COLUMN "event_id" UUID;
ALTER TABLE "guests" ADD COLUMN "event_id" UUID;
ALTER TABLE "physical_arrivals" ADD COLUMN "event_id" UUID;
ALTER TABLE "invitation_support_requests" ADD COLUMN "event_id" UUID;

UPDATE "hosts" SET "event_id" = '00000000-0000-4000-8000-000000000001', "slug" = "id";
UPDATE "tables" SET "event_id" = '00000000-0000-4000-8000-000000000001';
UPDATE "guests" SET "event_id" = '00000000-0000-4000-8000-000000000001';
UPDATE "physical_arrivals" SET "event_id" = '00000000-0000-4000-8000-000000000001';
UPDATE "invitation_support_requests" SET "event_id" = '00000000-0000-4000-8000-000000000001';

ALTER TABLE "hosts" ALTER COLUMN "event_id" SET NOT NULL, ALTER COLUMN "slug" SET NOT NULL;
ALTER TABLE "tables" ALTER COLUMN "event_id" SET NOT NULL;
ALTER TABLE "guests" ALTER COLUMN "event_id" SET NOT NULL;
ALTER TABLE "physical_arrivals" ALTER COLUMN "event_id" SET NOT NULL;
ALTER TABLE "invitation_support_requests" ALTER COLUMN "event_id" SET NOT NULL;

-- Hosts: a slug per event for addresses, and (event_id, id) for composite keys.
CREATE UNIQUE INDEX "hosts_event_id_slug_key" ON "hosts"("event_id", "slug");
CREATE UNIQUE INDEX "hosts_event_id_id_key" ON "hosts"("event_id", "id");

-- Tables are numbered within their event.
ALTER TABLE "tables" DROP CONSTRAINT "tables_pkey",
ADD CONSTRAINT "tables_pkey" PRIMARY KEY ("event_id", "number");
DROP INDEX "tables_host_id_idx";
CREATE INDEX "tables_event_id_host_id_idx" ON "tables"("event_id", "host_id");

-- Guests: a name is unique within its event, and every index leads with it.
DROP INDEX "guests_normalized_name_key";
CREATE UNIQUE INDEX "guests_event_id_normalized_name_key" ON "guests"("event_id", "normalized_name");
DROP INDEX "guests_email_idx";
DROP INDEX "guests_invited_by_status_idx";
DROP INDEX "guests_status_checked_in_at_idx";
DROP INDEX "guests_status_table_number_idx";
CREATE INDEX "guests_event_id_email_idx" ON "guests"("event_id", "email");
CREATE INDEX "guests_event_id_invited_by_status_idx" ON "guests"("event_id", "invited_by", "status");
CREATE INDEX "guests_event_id_status_table_number_idx" ON "guests"("event_id", "status", "table_number");
CREATE INDEX "guests_event_id_status_checked_in_at_idx" ON "guests"("event_id", "status", "checked_in_at");

DROP INDEX "invitation_support_requests_status_created_at_idx";
CREATE INDEX "invitation_support_requests_event_id_status_created_at_idx" ON "invitation_support_requests"("event_id", "status", "created_at");

DROP INDEX "physical_arrivals_recorded_at_idx";
DROP INDEX "physical_arrivals_table_number_undone_at_idx";
CREATE INDEX "physical_arrivals_event_id_table_number_undone_at_idx" ON "physical_arrivals"("event_id", "table_number", "undone_at");
CREATE INDEX "physical_arrivals_event_id_recorded_at_idx" ON "physical_arrivals"("event_id", "recorded_at");

-- Foreign keys. The composite ones are what keep each event's records together.
ALTER TABLE "hosts" ADD CONSTRAINT "hosts_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tables" ADD CONSTRAINT "tables_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tables" ADD CONSTRAINT "tables_event_id_host_id_fkey" FOREIGN KEY ("event_id", "host_id") REFERENCES "hosts"("event_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guests" ADD CONSTRAINT "guests_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guests" ADD CONSTRAINT "guests_event_id_invited_by_fkey" FOREIGN KEY ("event_id", "invited_by") REFERENCES "hosts"("event_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guests" ADD CONSTRAINT "guests_event_id_table_number_fkey" FOREIGN KEY ("event_id", "table_number") REFERENCES "tables"("event_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitation_support_requests" ADD CONSTRAINT "invitation_support_requests_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "physical_arrivals" ADD CONSTRAINT "physical_arrivals_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "physical_arrivals" ADD CONSTRAINT "physical_arrivals_event_id_table_number_fkey" FOREIGN KEY ("event_id", "table_number") REFERENCES "tables"("event_id", "number") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The settings now live on each event.
DROP TABLE "event_settings";
