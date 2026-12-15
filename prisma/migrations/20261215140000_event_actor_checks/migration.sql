-- The people behind an event's records belong to that event
-- (docs/plans/stage-2-multi-event.md, from the PR 1 and 2 review).
--
-- The composite foreign keys keep a guest with its own event's host and table,
-- but "who checked this guest in" and "who counted these printed cards" are
-- plain references to users, so a staff member of one event could be recorded
-- against another's. The app never does that (it checks the person's role in
-- the event first); these triggers make the database refuse it too, which
-- matters most once the event comes from an address a mistake could get wrong.
--
-- A person may act in an event if they are the platform super admin (an owner
-- everywhere, with no membership) or a member of it. Rows are checked when
-- they are written or when the person on them changes, never afterwards, so
-- history survives a person leaving an event.

CREATE FUNCTION "event_actor_allowed"(actor text, in_event uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM "users" WHERE "id" = actor AND "role" = 'super_admin')
      OR EXISTS (SELECT 1 FROM "event_members" WHERE "user_id" = actor AND "event_id" = in_event);
$$ LANGUAGE sql STABLE;

CREATE FUNCTION "guests_checked_in_by_member"() RETURNS trigger AS $$
BEGIN
  IF NEW."checked_in_by" IS NOT NULL AND NOT "event_actor_allowed"(NEW."checked_in_by", NEW."event_id") THEN
    RAISE EXCEPTION 'A guest can only be checked in by someone who belongs to its event' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "guests_checked_in_by_member"
BEFORE INSERT OR UPDATE OF "checked_in_by", "event_id" ON "guests"
FOR EACH ROW EXECUTE FUNCTION "guests_checked_in_by_member"();

CREATE FUNCTION "physical_arrivals_actors_members"() RETURNS trigger AS $$
BEGIN
  IF NOT "event_actor_allowed"(NEW."recorded_by", NEW."event_id")
     OR (NEW."undone_by" IS NOT NULL AND NOT "event_actor_allowed"(NEW."undone_by", NEW."event_id")) THEN
    RAISE EXCEPTION 'Printed cards can only be counted by someone who belongs to the event' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "physical_arrivals_actors_members"
BEFORE INSERT OR UPDATE OF "recorded_by", "undone_by", "event_id" ON "physical_arrivals"
FOR EACH ROW EXECUTE FUNCTION "physical_arrivals_actors_members"();

-- A staff account stays inside its event from the other side too: its username
-- must carry that event's address, and it can't be moved to an event while it
-- is a member of another. (The existing trigger on event_members covers adding
-- a membership; this covers changing the account.)
CREATE FUNCTION "users_staff_in_own_event"() RETURNS trigger AS $$
DECLARE
  event_slug text;
BEGIN
  IF NEW."owner_event_id" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "slug" INTO event_slug FROM "events" WHERE "id" = NEW."owner_event_id";
  IF NEW."username" IS NULL OR left(NEW."username", length(event_slug) + 1) <> event_slug || ':' THEN
    RAISE EXCEPTION 'A staff account''s username must start with its event''s address' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "event_members" WHERE "user_id" = NEW."id" AND "event_id" <> NEW."owner_event_id") THEN
    RAISE EXCEPTION 'A staff account can only be a member of its own event' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_staff_in_own_event"
BEFORE INSERT OR UPDATE OF "owner_event_id", "username" ON "users"
FOR EACH ROW EXECUTE FUNCTION "users_staff_in_own_event"();

-- Staff usernames contain their event's address, so an address never changes.
CREATE FUNCTION "events_slug_fixed"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'An event''s address never changes: its staff sign in with it' USING ERRCODE = 'check_violation';
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "events_slug_fixed"
BEFORE UPDATE OF "slug" ON "events"
FOR EACH ROW WHEN (OLD."slug" IS DISTINCT FROM NEW."slug")
EXECUTE FUNCTION "events_slug_fixed"();
