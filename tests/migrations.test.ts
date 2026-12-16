import "dotenv/config";

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";

import { Client } from "pg";

// The migrations that turn one event into many, run against the data they will
// meet in production: rows made by the app BEFORE events existed. A throwaway
// database is built up to the last pre-event migration, filled with awkward
// but plausible rows, then taken through the remaining migrations. Local
// database only; the scratch database is dropped afterwards.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const FIRST_EVENT_MIGRATION = "20261215120000_events";
const FIRST_EVENT = "00000000-0000-4000-8000-000000000001";
const migrations = readdirSync("prisma/migrations", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const before_events = migrations.filter((name) => name < FIRST_EVENT_MIGRATION);
const from_events = migrations.filter((name) => name >= FIRST_EVENT_MIGRATION);

function urlFor(database: string) {
  const target = new URL(url);
  target.pathname = `/${database}`;
  return target.toString();
}

/** A scratch database, with the given migrations applied in order. */
async function scratch(name: string, apply: string[]): Promise<Client> {
  const admin = new Client({ connectionString: urlFor("postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const client = new Client({ connectionString: urlFor(name) });
  await client.connect();
  await runMigrations(client, apply);
  return client;
}

async function runMigrations(client: Client, names: string[]) {
  for (const name of names) {
    try {
      await client.query(readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"));
    } catch (error) {
      throw new Error(`Migration ${name} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
}

async function drop(client: Client | undefined, name: string) {
  await client?.end();
  const admin = new Client({ connectionString: urlFor("postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.end();
}

describe("migrating to many events", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  describe("a database with the old event's data", () => {
    const NAME = "the_invite_migration_test";
    let db: Client;

    /** An account as the old app made it: its display name is the username as typed. */
    const user = (id: string, username: string | null, role: string, banned = false) =>
      db.query(
        `INSERT INTO users (id, name, email, email_verified, username, display_username, role, banned, updated_at)
         VALUES ($1, $1, $2, true, $3, $3, $4, $5, now())`,
        [id, `${id}@old.invalid`, username, role, banned],
      );

    before(async () => {
      db = await scratch(NAME, before_events);

      // An earlier migration already made the settings row; production had changed it.
      await db.query(`UPDATE event_settings SET max_tables = 6, seats_per_table = 4 WHERE id = 1`);
      await db.query(`INSERT INTO hosts (id, name, capacity) VALUES ('old-host', 'Old Family', 8)`);
      await db.query(`INSERT INTO tables (number, capacity, host_id) VALUES (1, 4, 'old-host'), (2, 4, 'old-host'), (3, 4, NULL)`);

      // The accounts the old app could hold. Some are the kind a hand-edited or
      // half-set-up database has: no username (email-only), an empty one, no display name.
      await user("u-admin", "admin", "super_admin");
      await user("u-boss", "boss", "admin");
      await user("u-door", "door1", "check_in");
      await user("u-off", "off", "check_in", true);
      await user("u-nodisplay", "nodisplay", "check_in");
      await db.query(`UPDATE users SET display_username = NULL WHERE id = 'u-nodisplay'`);
      await user("u-null", null, "admin");
      await user("u-empty", "", "check_in");
      await db.query(`UPDATE users SET email = 'real.person@example.com' WHERE id = 'u-boss'`);

      await db.query(
        `INSERT INTO sessions (id, expires_at, token, updated_at, user_id) VALUES ('s-door', now() + interval '1 day', 'tok-door', now(), 'u-door')`,
      );
      await db.query(
        `INSERT INTO accounts (id, account_id, provider_id, user_id, password, updated_at) VALUES ('a-door', 'u-door', 'credential', 'u-door', 'hash', now())`,
      );

      await db.query(
        `INSERT INTO guests (id, name, normalized_name, email, invited_by, status, table_number, approved_at, check_in_token, checked_in_at, checked_in_by)
         VALUES ('11111111-1111-4111-8111-111111111111', 'Ada Lovelace', 'adalovelace', 'ada@example.com', 'old-host', 'APPROVED', 1, now(), 'AAAAAAAAAAAAAAAAAAAAAAAA', now(), 'u-door')`,
      );
      await db.query(`INSERT INTO physical_arrivals (id, table_number, count, recorded_by) VALUES ('22222222-2222-4222-8222-222222222222', 2, 3, 'u-door')`);
      await db.query(
        `INSERT INTO invitation_support_requests (id, name, email, issue_type, message, updated_at) VALUES ('33333333-3333-4333-8333-333333333333', 'Bo', 'bo@example.com', 'OTHER', 'hi', now())`,
      );

      await runMigrations(db, from_events);
    });
    after(() => drop(db, NAME));

    it("makes the old event, archived, with its own table settings", async () => {
      const { rows } = await db.query(`SELECT id, slug, name, time_zone, status, max_tables, seats_per_table, email_enabled FROM events`);
      assert.deepEqual(rows, [
        {
          id: FIRST_EVENT,
          slug: "iya-opeke-80",
          name: "Ìyá Òpékè @ 80",
          time_zone: "Africa/Lagos",
          status: "ARCHIVED",
          max_tables: 6,
          seats_per_table: 4,
          email_enabled: true,
        },
      ]);
    });

    it("keeps every host, table, guest, door count and help request, now in that event", async () => {
      for (const table of ["hosts", "tables", "guests", "physical_arrivals", "invitation_support_requests"]) {
        const { rows } = await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE event_id = $1)::int AS in_event FROM ${table}`, [FIRST_EVENT]);
        assert.equal(rows[0].n, rows[0].in_event, table);
        assert.ok(rows[0].n > 0, `${table} still has its rows`);
      }
      const { rows: hosts } = await db.query(`SELECT id, slug FROM hosts`);
      assert.deepEqual(hosts, [{ id: "old-host", slug: "old-host" }], "the old address keeps working");
      const { rows: guests } = await db.query(`SELECT table_number, checked_in_by FROM guests`);
      assert.deepEqual(guests, [{ table_number: 1, checked_in_by: "u-door" }], "still seated, still checked in by the same person");
    });

    it("turns the old accounts into the old event's staff, with their roles, usernames and sessions", async () => {
      const { rows } = await db.query(
        `SELECT u.id, u.username, u.display_username, u.role, u.banned, u.owner_event_id, m.role AS member_role
         FROM users u LEFT JOIN event_members m ON m.user_id = u.id WHERE u.id IN ('u-admin','u-boss','u-door','u-off','u-nodisplay') ORDER BY u.id`,
      );
      assert.deepEqual(rows, [
        { id: "u-admin", username: "iya-opeke-80:admin", display_username: "admin", role: "user", banned: false, owner_event_id: FIRST_EVENT, member_role: "OWNER" },
        { id: "u-boss", username: "iya-opeke-80:boss", display_username: "boss", role: "user", banned: false, owner_event_id: FIRST_EVENT, member_role: "MANAGER" },
        { id: "u-door", username: "iya-opeke-80:door1", display_username: "door1", role: "user", banned: false, owner_event_id: FIRST_EVENT, member_role: "CHECK_IN" },
        { id: "u-nodisplay", username: "iya-opeke-80:nodisplay", display_username: "nodisplay", role: "user", banned: false, owner_event_id: FIRST_EVENT, member_role: "CHECK_IN" },
        { id: "u-off", username: "iya-opeke-80:off", display_username: "off", role: "user", banned: true, owner_event_id: FIRST_EVENT, member_role: "CHECK_IN" },
      ]);
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM sessions WHERE user_id = 'u-door'`)).rows[0].n, 1, "still signed in");
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM accounts WHERE user_id = 'u-door'`)).rows[0].n, 1, "same password");
    });

    it("gives event #1 the venue and colour its cards printed, and the checks on their length", async () => {
      const { rows } = await db.query(`SELECT venue, colour_of_the_day FROM events WHERE id = $1`, [FIRST_EVENT]);
      assert.deepEqual(rows, [{ venue: "AB FOUNDATION CIVIC CENTER, ADO-EKITI", colour_of_the_day: "WHITE AND OFI" }]);
      await assert.rejects(db.query(`UPDATE events SET venue = '' WHERE id = $1`, [FIRST_EVENT]), /events_venue_length/);
    });

    it("puts every event on the one design that existed, and checks the shape of a design key", async () => {
      const { rows } = await db.query(`SELECT design_key FROM events WHERE id = $1`, [FIRST_EVENT]);
      assert.deepEqual(rows, [{ design_key: "classic-floral" }]);
      await assert.rejects(db.query(`UPDATE events SET design_key = 'Not A Key' WHERE id = $1`, [FIRST_EVENT]), /events_design_key_format/);
      await assert.rejects(db.query(`UPDATE events SET design_key = NULL WHERE id = $1`, [FIRST_EVENT]), /not-null|null value/);
    });

    it("keeps the card's front lines and colour within bounds, and a publish request on drafts only", async () => {
      const { rows } = await db.query(`SELECT card_line_1, card_line_2, card_colour_key, publish_requested_at, publish_note FROM events WHERE id = $1`, [FIRST_EVENT]);
      assert.deepEqual(rows, [{ card_line_1: null, card_line_2: null, card_colour_key: null, publish_requested_at: null, publish_note: null }]);
      await assert.rejects(db.query(`UPDATE events SET card_line_1 = '' WHERE id = $1`, [FIRST_EVENT]), /events_card_line_1_length/);
      await assert.rejects(db.query(`UPDATE events SET card_colour_key = 'Bad Key' WHERE id = $1`, [FIRST_EVENT]), /events_card_colour_key_format/);
      await assert.rejects(db.query(`UPDATE events SET publish_requested_at = now() WHERE id = $1`, [FIRST_EVENT]), /events_publish_request_draft_only/, "event #1 has ended");
    });

    it("names the event role MANAGER and the guest flag created_by_manager, keeping every value", async () => {
      const { rows: roles } = await db.query(`SELECT unnest(enum_range(NULL::"EventRole"))::text AS role`);
      assert.deepEqual(roles.map((r) => r.role), ["OWNER", "MANAGER", "CHECK_IN"], "no ADMIN event role is left");
      const { rows: columns } = await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'guests' AND column_name LIKE 'created_by_%' ORDER BY 1`,
      );
      assert.deepEqual(columns, [{ column_name: "created_by_manager" }]);
    });

    it("gives staff placeholder emails that carry the event, so two events can each have a door1", async () => {
      const { rows } = await db.query(`SELECT email FROM users WHERE id IN ('u-door', 'u-boss') ORDER BY id`);
      assert.deepEqual(rows, [{ email: "boss@iya-opeke-80.staff.invalid" }, { email: "door1@iya-opeke-80.staff.invalid" }]);
    });

    it("leaves an account with no username out of the event, with no powers, instead of failing", async () => {
      const { rows } = await db.query(
        `SELECT u.id, u.username, u.role, u.owner_event_id, (SELECT count(*)::int FROM event_members m WHERE m.user_id = u.id) AS memberships
         FROM users u WHERE u.id IN ('u-null', 'u-empty') ORDER BY u.id`,
      );
      assert.deepEqual(rows, [
        { id: "u-empty", username: "", role: "user", owner_event_id: null, memberships: 0 },
        { id: "u-null", username: null, role: "user", owner_event_id: null, memberships: 0 },
      ]);
    });

    it("ends with the new rules in force", async () => {
      await assert.rejects(db.query(`UPDATE users SET role = 'admin' WHERE id = 'u-door'`), /users_role_known/);
      await assert.rejects(db.query(`UPDATE users SET role = 'super_admin' WHERE id = 'u-door'`), /users_staff_not_platform/);
      // A staff name without its event is refused (by the trigger, which runs before the constraint behind it).
      await assert.rejects(db.query(`UPDATE users SET username = 'door1' WHERE id = 'u-door'`), /must start with its event|users_staff_username/);
      await assert.rejects(db.query(`UPDATE users SET username = 'other-event:door1' WHERE id = 'u-door'`), /must start with its event/);
      await assert.rejects(db.query(`UPDATE events SET slug = 'renamed'`), /address never changes/);
    });
  });

  describe("a database that never had an event", () => {
    const NAME = "the_invite_migration_test_fresh";
    let db: Client;
    before(async () => {
      db = await scratch(NAME, before_events);
      await db.query(
        `INSERT INTO users (id, name, email, username, display_username, role, updated_at) VALUES
           ('f-super', 'root', 'root@old.invalid', 'root', 'root', 'super_admin', now()),
           ('f-door', 'door', 'door@old.invalid', 'door', 'door', 'check_in', now())`,
      );
      await runMigrations(db, from_events);
    });
    after(() => drop(db, NAME));

    it("makes no event, keeps a super admin as the platform's, and leaves the rest with no powers", async () => {
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM events`)).rows[0].n, 0);
      const { rows } = await db.query(`SELECT id, username, role, owner_event_id FROM users ORDER BY id`);
      assert.deepEqual(rows, [
        { id: "f-door", username: "door", role: "user", owner_event_id: null },
        { id: "f-super", username: "root", role: "super_admin", owner_event_id: null },
      ]);
    });
  });

  describe("an empty database", () => {
    const NAME = "the_invite_migration_test_empty";
    let db: Client;
    before(async () => {
      db = await scratch(NAME, migrations);
    });
    after(() => drop(db, NAME));

    it("migrates from nothing with no event and no accounts", async () => {
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM events`)).rows[0].n, 0);
      assert.equal((await db.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n, 0);
    });
  });
});
