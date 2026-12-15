import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  it,
  mock,
} from "node:test";

import {
  assignTable,
  createHost,
  deleteHost,
  getEventSettings,
  getHostsOverview,
  HostManagementError,
  renameHost,
  setHostAcceptingRequests,
  slugify,
  updateEventSettings,
  type HostManagementErrorCode,
} from "@/lib/data/host-management";
import {
  cancelGuest,
  createGuest,
  createGuestRequest,
  getHostOccupancy,
} from "@/lib/data/guests";
import { getHostName, getPublicHost, getPublicHosts } from "@/lib/data/hosts";
import { approveInvitation } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Managing hosts and tables, against a real database, in events of the tests'
// own (removed afterwards); only against a local database.
const url = process.env.DATABASE_URL ?? "";
const isLocal =
  /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const EVENT_SLUG = "test-host-management";
let EVENT = "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const TABLES = [9801, 9802, 9803, 9804];
const ok = async () => ({ id: "test-email-id" });

async function rejectsWith(
  code: HostManagementErrorCode,
  promise: Promise<unknown>,
  message?: RegExp,
) {
  await assert.rejects(promise, (error) => {
    assert.ok(
      error instanceof HostManagementError,
      `expected HostManagementError, got ${error}`,
    );
    assert.equal(error.code, code);
    if (message) assert.match(error.message, message);
    return true;
  });
}
const capacityOf = async (id: string) =>
  (await prisma.host.findUniqueOrThrow({ where: { id } })).capacity;
const tableAt = (number: number) =>
  prisma.table.findUniqueOrThrow({ where: { eventId_number: { eventId: EVENT, number } } });
const hostOf = async (number: number) => (await tableAt(number)).hostId;

describe("slugs", () => {
  it("makes a stable address from a host's name", () => {
    assert.equal(slugify("Kikelomo's Guests"), "kikelomos-guests");
    assert.equal(slugify("Ìyá Òpékè's Friends"), "iya-opekes-friends");
    assert.equal(
      slugify("  Prince  Adeniyi’s Guests!! "),
      "prince-adeniyis-guests",
    );
    assert.equal(slugify("!!!"), "host");
    assert.ok(slugify("x".repeat(80)).length <= 40);
  });
});

describe(
  "host management",
  { skip: !isLocal && "DATABASE_URL is not a local database" },
  () => {
    const removeFixtures = () => deleteTestEvent(EVENT_SLUG);

    beforeEach(async () => {
      mock.method(console, "error", () => {});
      EVENT = (await createTestEvent(EVENT_SLUG)).id;
      // Free tables to hand out.
      await prisma.table.createMany({
        data: TABLES.map((number) => ({ eventId: EVENT, number, capacity: 2, hostId: null })),
      });
    });
    afterEach(async () => {
      mock.restoreAll();
      await removeFixtures();
    });
    after(async () => {
      await removeFixtures();
      await prisma.$disconnect();
    });

    describe("hosts", () => {
      it("creates a host with an address from its name, a random id, no tables, taking requests", async () => {
        const host = await createHost(EVENT, "  Zzhost  Kikelomo's Guests ");
        assert.match(host.id, UUID);
        assert.deepEqual(
          { slug: host.slug, name: host.name },
          { slug: "zzhost-kikelomos-guests", name: "Zzhost Kikelomo's Guests" },
        );
        const row = await prisma.host.findUniqueOrThrow({
          where: { id: host.id },
        });
        assert.equal(row.capacity, 0);
        assert.equal(row.acceptingRequests, true);
      });

      it("refuses a name another host has, in any case, and gives a different address to a lookalike", async () => {
        await createHost(EVENT, "Zzhost Same");
        await rejectsWith("NAME_TAKEN", createHost(EVENT, "zzhost same"));
        const lookalike = await createHost(EVENT, "Zzhost Same!");
        assert.equal(lookalike.slug, "zzhost-same-2");
      });

      it("refuses names that are too short, too long or have control characters", async () => {
        for (const name of [
          "",
          " ",
          "Z",
          "Zzhost " + "x".repeat(60),
          "Zzhost\u0000bad",
          42,
        ]) {
          await rejectsWith("INVALID", createHost(EVENT, name));
        }
      });

      it("renames a host, keeping its id, and refuses a name that's taken", async () => {
        const a = await createHost(EVENT, "Zzhost Alpha");
        await createHost(EVENT, "Zzhost Beta");
        const renamed = await renameHost(EVENT, a.id, "Zzhost Alpha Family");
        assert.deepEqual(renamed, {
          id: a.id,
          name: "Zzhost Alpha Family",
          changed: true,
        });
        assert.equal(
          await getHostName(EVENT, a.id),
          "Zzhost Alpha Family",
          "cards print the new name",
        );
        await rejectsWith("NAME_TAKEN", renameHost(EVENT, a.id, "ZZHOST BETA"));
        assert.equal(
          (await renameHost(EVENT, a.id, "Zzhost Alpha Family")).changed,
          false,
        );
        await rejectsWith(
          "NOT_FOUND",
          renameHost(EVENT, "no-such-host", "Zzhost Whatever"),
        );
      });

      it("hides a host from the public page and its requests, but not from managers or its guests' cards", async () => {
        const host = await createHost(EVENT, "Zzhost Hidden");
        await assignTable(EVENT, 9801, host.id);
        await setHostAcceptingRequests(EVENT, host.id, false);

        assert.ok(!(await getPublicHosts(EVENT)).some((h) => h.slug === host.slug));
        assert.equal(await getPublicHost(EVENT, host.slug), null);
        await assert.rejects(
          createGuestRequest(EVENT, {
            name: "Zzhost Public Guest",
            email: "p@host-test.invalid",
            invitedBy: host.id,
          }),
        );
        // A manager can still add and approve guests for it, and their cards still name it.
        const guest = await createGuest(EVENT, {
          name: "Zzhost Manager Guest",
          email: "a@host-test.invalid",
          invitedBy: host.id,
        });
        assert.equal(
          (await approveInvitation(EVENT, guest.id, ok)).guest.tableNumber,
          9801,
        );
        assert.equal(await getHostName(EVENT, host.id), "Zzhost Hidden");

        await setHostAcceptingRequests(EVENT, host.id, true);
        assert.ok((await getPublicHosts(EVENT)).some((h) => h.slug === host.slug));
      });

      it("deletes a host only when it has no guests and no tables", async () => {
        const host = await createHost(EVENT, "Zzhost Doomed");
        await assignTable(EVENT, 9801, host.id);
        await rejectsWith("IN_USE", deleteHost(EVENT, host.id), /still has tables/);
        await assignTable(EVENT, 9801, null);

        const guest = await createGuest(EVENT, {
          name: "Zzhost Rejected One",
          email: "r@host-test.invalid",
          invitedBy: host.id,
        });
        await prisma.guest.update({
          where: { id: guest.id },
          data: { status: "REJECTED" },
        });
        await rejectsWith(
          "IN_USE",
          deleteHost(EVENT, host.id),
          /1 guest record.*Hide it/,
        );
        await prisma.guest.delete({ where: { id: guest.id } });

        assert.deepEqual(await deleteHost(EVENT, host.id), { name: "Zzhost Doomed" });
        assert.equal(await prisma.host.count({ where: { id: host.id } }), 0);
        await rejectsWith("NOT_FOUND", deleteHost(EVENT, host.id));
      });
    });

    describe("tables", () => {
      it("gives a free table to a host, and its capacity follows the seats", async () => {
        const host = await createHost(EVENT, "Zzhost Grows");
        await assignTable(EVENT, 9801, host.id);
        await assignTable(EVENT, 9802, host.id);
        assert.equal(await capacityOf(host.id), 4);
        assert.equal((await getHostOccupancy(EVENT, host.id)).capacity, 4);
      });

      it("moves a table between hosts, recalculating both, and keeps its card type", async () => {
        const a = await createHost(EVENT, "Zzhost From");
        const b = await createHost(EVENT, "Zzhost To");
        await assignTable(EVENT, 9801, a.id);
        await prisma.table.update({
          where: { eventId_number: { eventId: EVENT, number: 9801 } },
          data: { cardType: "PHYSICAL" },
        });

        const moved = await assignTable(EVENT, 9801, b.id);
        assert.deepEqual(moved, {
          from: "Zzhost From",
          to: "Zzhost To",
          changed: true,
        });
        assert.deepEqual(
          [await capacityOf(a.id), await capacityOf(b.id)],
          [0, 2],
        );
        assert.equal((await tableAt(9801)).cardType, "PHYSICAL");
        assert.equal((await assignTable(EVENT, 9801, b.id)).changed, false);
      });

      it("gives a table up, back to nobody", async () => {
        const host = await createHost(EVENT, "Zzhost Shrinks");
        await assignTable(EVENT, 9801, host.id);
        await assignTable(EVENT, 9801, null);
        assert.equal(await hostOf(9801), null);
        assert.equal(await capacityOf(host.id), 0);
      });

      it("refuses to move a table while approved guests are seated there, changing nothing", async () => {
        const a = await createHost(EVENT, "Zzhost Busy");
        const b = await createHost(EVENT, "Zzhost Wants");
        await assignTable(EVENT, 9801, a.id);
        const guest = await createGuest(EVENT, {
          name: "Zzhost Seated",
          email: "s@host-test.invalid",
          invitedBy: a.id,
        });
        await approveInvitation(EVENT, guest.id, ok);

        await rejectsWith(
          "TABLE_BUSY",
          assignTable(EVENT, 9801, b.id),
          /1 approved guest is seated at table 9801\. Move them/,
        );
        await rejectsWith("TABLE_BUSY", assignTable(EVENT, 9801, null));
        assert.equal(await hostOf(9801), a.id);
        assert.deepEqual(
          [await capacityOf(a.id), await capacityOf(b.id)],
          [2, 0],
        );

        // Once the guest is no longer seated there (cancelled), the table can go.
        await cancelGuest(EVENT, guest.id);
        assert.equal((await assignTable(EVENT, 9801, b.id)).changed, true);
      });

      it("refuses an unknown table or host", async () => {
        await rejectsWith("TABLE_NOT_FOUND", assignTable(EVENT, 99999, null));
        await rejectsWith("NOT_FOUND", assignTable(EVENT, 9801, "no-such-host"));
        assert.equal(await hostOf(9801), null);
      });

      it("can't be raced: an approval and the table moving away never both win", async () => {
        const a = await createHost(EVENT, "Zzhost Race From");
        const b = await createHost(EVENT, "Zzhost Race To");
        await assignTable(EVENT, 9801, a.id);
        const guest = await createGuest(EVENT, {
          name: "Zzhost Racer",
          email: "race@host-test.invalid",
          invitedBy: a.id,
        });
        const [approval, move] = await Promise.allSettled([
          approveInvitation(EVENT, guest.id, ok),
          assignTable(EVENT, 9801, b.id),
        ]);
        const table = await tableAt(9801);
        const seated = await prisma.guest.count({
          where: { eventId: EVENT, tableNumber: 9801, status: "APPROVED" },
        });
        if (table.hostId === b.id) {
          assert.equal(
            seated,
            0,
            "the table moved, so nobody of A's is seated there",
          );
          assert.equal(approval.status, "rejected");
        } else {
          assert.equal(seated, 1);
          assert.equal(move.status, "rejected");
        }
      });
    });

    describe("the overview", () => {
      it("lists each host's tables, seats and guests, and the free tables", async () => {
        const host = await createHost(EVENT, "Zzhost Overview");
        await assignTable(EVENT, 9801, host.id);
        await assignTable(EVENT, 9802, host.id);
        await prisma.table.update({
          where: { eventId_number: { eventId: EVENT, number: 9802 } },
          data: { cardType: "PHYSICAL" },
        });
        const seated = await createGuest(EVENT, {
          name: "Zzhost Over One",
          email: "o1@host-test.invalid",
          invitedBy: host.id,
        });
        await approveInvitation(EVENT, seated.id, ok);
        await createGuest(EVENT, {
          name: "Zzhost Over Two",
          email: "o2@host-test.invalid",
          invitedBy: host.id,
        });

        const overview = await getHostsOverview(EVENT);
        const summary = overview.hosts.find((h) => h.id === host.id)!;
        assert.equal(summary.capacity, 4);
        assert.equal(summary.physicalSeats, 2);
        assert.deepEqual(
          summary.tables.map((t) => [t.number, t.cardType, t.seated]),
          [
            [9801, "DIGITAL", 1],
            [9802, "PHYSICAL", 0],
          ],
        );
        assert.deepEqual(summary.guests, {
          pending: 1,
          approved: 1,
          rejected: 0,
          cancelled: 0,
          checkedIn: 0,
        });
        assert.ok(overview.unassigned.some((t) => t.number === 9803));
        assert.ok(!overview.unassigned.some((t) => t.number === 9801));
      });
    });
  },
);

describe(
  "event settings",
  { skip: !isLocal && "DATABASE_URL is not a local database" },
  () => {
    const SETTINGS_SLUG = "test-host-management-settings";
    const original = { maxTables: 6, seatsPerTable: 2 };
    before(async () => {
      EVENT = (await createTestEvent(SETTINGS_SLUG, original)).id;
      await updateEventSettings(EVENT, original); // makes tables 1 to 6
      const host = await createHost(EVENT, "Zzhost Seated Tables");
      await assignTable(EVENT, 1, host.id);
      await assignTable(EVENT, 2, host.id);
    });
    after(async () => {
      await deleteTestEvent(SETTINGS_SLUG);
      await prisma.$disconnect();
    });

    it("refuses numbers that aren't sensible", async () => {
      for (const input of [
        { maxTables: 0, seatsPerTable: 10 },
        { maxTables: 80.5, seatsPerTable: 10 },
        { maxTables: "x", seatsPerTable: 10 },
        { maxTables: 80, seatsPerTable: 0 },
        { maxTables: 501, seatsPerTable: 10 },
      ]) {
        await rejectsWith("INVALID", updateEventSettings(EVENT, input));
      }
      assert.deepEqual(await getEventSettings(EVENT), original);
    });

    it("adds tables, unassigned and digital, and removes them again", async () => {
      const more = original.maxTables + 2;
      await updateEventSettings(EVENT, {
        maxTables: more,
        seatsPerTable: original.seatsPerTable,
      });
      const added = await prisma.table.findMany({
        where: { eventId: EVENT, number: { gt: original.maxTables } },
        orderBy: { number: "asc" },
      });
      assert.deepEqual(
        added.map((t) => [t.number, t.hostId, t.cardType, t.capacity]),
        [
          [original.maxTables + 1, null, "DIGITAL", original.seatsPerTable],
          [original.maxTables + 2, null, "DIGITAL", original.seatsPerTable],
        ],
      );
      await updateEventSettings(EVENT, original);
      assert.equal(
        await prisma.table.count({
          where: { eventId: EVENT, number: { gt: original.maxTables } },
        }),
        0,
      );
    });

    it("refuses fewer tables while a table above the limit belongs to a host", async () => {
      const host = await createHost(EVENT, "Zzhost Above");
      await updateEventSettings(EVENT, {
        maxTables: original.maxTables + 1,
        seatsPerTable: original.seatsPerTable,
      });
      await assignTable(EVENT, original.maxTables + 1, host.id);
      await rejectsWith(
        "TABLE_BUSY",
        updateEventSettings(EVENT, original),
        new RegExp(`Table ${original.maxTables + 1} is still in use`),
      );
      await assignTable(EVENT, original.maxTables + 1, null);
      await deleteHost(EVENT, host.id);
      await updateEventSettings(EVENT, original);
    });

    it("changes every table's seats, and every host's capacity follows", async () => {
      const host = await prisma.host.findFirstOrThrow({
        where: { eventId: EVENT, tables: { some: {} } },
        include: { tables: true },
      });
      await updateEventSettings(EVENT, {
        maxTables: original.maxTables,
        seatsPerTable: original.seatsPerTable + 1,
      });
      assert.equal(
        await capacityOf(host.id),
        host.tables.length * (original.seatsPerTable + 1),
      );
      await updateEventSettings(EVENT, original);
      assert.equal(
        await capacityOf(host.id),
        host.tables.length * original.seatsPerTable,
      );
    });
  },
);

describe("who can manage hosts", () => {
  const actions = readFileSync("lib/actions/hosts.ts", "utf8");

  it("makes every host action take the event's address and check for an owner of it before anything else", () => {
    const names = [...actions.matchAll(/export async function (\w+Action)\(/g)].map((m) => m[1]);
    assert.deepEqual(names.sort(), [
      "assignTableAction",
      "createHostAction",
      "deleteHostAction",
      "renameHostAction",
      "setHostAcceptingRequestsAction",
      "setTableTypeAction",
      "updateEventSettingsAction",
    ]);
    for (const name of names) {
      const start = actions.indexOf(`function ${name}(`);
      const next = actions.indexOf("\nexport ", start + 1);
      const body = actions.slice(start, next < 0 ? undefined : next);
      assert.match(body.slice(0, body.indexOf("{")), /\bslug: string/, `${name} is given the event's address first`);
      const check = body.indexOf("await gate(slug)");
      assert.ok(check > 0, `${name} checks for an owner`);
      assert.doesNotMatch(body.slice(body.indexOf("{"), check), /await\s+[A-Za-z]/, `${name} awaits nothing first`);
    }
    // The gate asks for an owner of the event, and for an event that can still be changed.
    assert.match(actions, /requireEventWrite\(typeof slug === "string" \? slug : "", EVENT_ROLE\.OWNER\)/);
  });

  it("checks for an owner of the event on both pages before reading anything", () => {
    for (const file of ["components/app/manage/hosts/hosts-overview.tsx", "components/app/manage/hosts/host-detail.tsx"]) {
      const source = readFileSync(file, "utf8");
      const check = source.indexOf("requireEventRole(slug, EVENT_ROLE.OWNER)");
      const read = source.search(/await getHost(sOverview|Summary)\(/);
      assert.ok(check > 0 && read > check, `${file}: the owner is checked before the hosts are read`);
    }
    assert.doesNotMatch(actions, /EVENT_ROLE\.MANAGER/, "no host action settles for an ordinary manager");
  });

  it("sends a manager who opens an owner page back to the event's dashboard, not away", () => {
    const session = readFileSync("lib/session.ts", "utf8");
    const body = session.slice(session.indexOf("export async function requireEventRole"), session.indexOf("export async function requireEventWrite"));
    assert.match(body, /redirect\(atLeast\(some\.role, EVENT_ROLE\.MANAGER\) \? routes\.manage\(slug\) : homeFor\(some\.role, slug\)\)/);
  });

  it("shows host management links only to owners", () => {
    assert.match(readFileSync("components/app/manage/manage-frame.tsx", "utf8"), /role === EVENT_ROLE\.OWNER && \(/);
    assert.match(readFileSync("components/app/manage/dashboard.tsx", "utf8"), /canManage=\{role === EVENT_ROLE\.OWNER\}/);
  });
});
