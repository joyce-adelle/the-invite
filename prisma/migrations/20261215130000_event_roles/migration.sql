-- Per-event roles and accounts (docs/plans/stage-2-multi-event.md, PR 2).
--
-- users.role becomes the PLATFORM role only ('super_admin' or 'user'). What
-- someone may do in an event is a row in event_members. Accounts made inside an
-- event (admins and door staff) belong to it: users.owner_event_id, a username
-- of the form "<event slug>:<name>" so two events can each have a "door1", and
-- a placeholder email that includes the slug for the same reason.
--
-- Existing accounts become event #1's staff (an old super admin becomes its
-- owner there). Nobody becomes a platform super admin here: run
-- `npm run db:seed:admin` afterwards to make ADMIN_USERNAME one. Deploy this
-- together with the events migration, after a backup.

-- CreateEnum
CREATE TYPE "EventRole" AS ENUM ('OWNER', 'ADMIN', 'CHECK_IN');

-- CreateTable
CREATE TABLE "event_members" (
    "event_id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "EventRole" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_members_pkey" PRIMARY KEY ("event_id","user_id")
);

CREATE INDEX "event_members_user_id_idx" ON "event_members"("user_id");

ALTER TABLE "event_members" ADD CONSTRAINT "event_members_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "users" ADD COLUMN "owner_event_id" UUID;

CREATE INDEX "users_owner_event_id_idx" ON "users"("owner_event_id");

ALTER TABLE "users" ADD CONSTRAINT "users_owner_event_id_fkey" FOREIGN KEY ("owner_event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The role check is replaced after the accounts are moved over (the old one
-- doesn't allow 'user').
ALTER TABLE "users" DROP CONSTRAINT "users_role_known";

-- Existing accounts. With event #1 present (any database that had hosts), those
-- with a username become its staff: the old role is their role there, and
-- their username and placeholder email gain the event's slug. An account with
-- no username (or an empty one) can't sign in at all, since sign-in is by
-- username, so it is left out: no event, no membership, no powers. Without
-- event #1 (a database that never had an event), a super admin stays one and
-- the rest simply become plain accounts with no event.
DO $$
DECLARE
  first_event CONSTANT uuid := '00000000-0000-4000-8000-000000000001';
BEGIN
  IF EXISTS (SELECT 1 FROM "events" WHERE "id" = first_event) THEN
    INSERT INTO "event_members" ("event_id", "user_id", "role")
    SELECT first_event, "id",
      CASE "role" WHEN 'super_admin' THEN 'OWNER' WHEN 'admin' THEN 'ADMIN' ELSE 'CHECK_IN' END::"EventRole"
    FROM "users"
    WHERE "username" IS NOT NULL AND "username" <> '';

    UPDATE "users" SET
      "display_username" = COALESCE("display_username", "username"),
      "email" = lower("username") || '@iya-opeke-80.staff.invalid',
      "username" = 'iya-opeke-80:' || lower("username"),
      "owner_event_id" = first_event
    WHERE "username" IS NOT NULL AND "username" <> '';

    -- Every account has only a platform role now, and no powers until a membership says so.
    UPDATE "users" SET "role" = 'user';
  ELSE
    UPDATE "users" SET "role" = 'user' WHERE "role" <> 'super_admin';
  END IF;
END
$$;

-- Constraints Prisma's schema language can't express (kept in sync by hand).
ALTER TABLE "users" ADD CONSTRAINT "users_role_known" CHECK ("role" IN ('super_admin', 'user'));
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'user';

-- An event's staff are never platform super admins, and are exactly the accounts whose
-- username carries an event ("<slug>:<name>").
ALTER TABLE "users" ADD CONSTRAINT "users_staff_not_platform" CHECK ("owner_event_id" IS NULL OR "role" = 'user');
ALTER TABLE "users" ADD CONSTRAINT "users_staff_username" CHECK (("owner_event_id" IS NOT NULL) = (position(':' in COALESCE("username", '')) > 0));

-- A staff account can only be a member of the event it belongs to. (The app
-- never tries; this stops a bug or a hand-written statement from doing it.)
CREATE FUNCTION "event_members_staff_in_own_event"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "users"
    WHERE "id" = NEW."user_id" AND "owner_event_id" IS NOT NULL AND "owner_event_id" <> NEW."event_id"
  ) THEN
    RAISE EXCEPTION 'A staff account can only be a member of its own event' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "event_members_staff_in_own_event"
BEFORE INSERT OR UPDATE ON "event_members"
FOR EACH ROW EXECUTE FUNCTION "event_members_staff_in_own_event"();
