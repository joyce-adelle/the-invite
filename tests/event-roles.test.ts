import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";

import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { accessFor, roleIn } from "@/lib/event-access";
import type { Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE, PLATFORM_ROLE, type EventRole } from "@/lib/roles";
import {
  createStaffAccount,
  insertStaffAccount,
  listStaffAccounts,
  resetStaffAccountPassword,
  setStaffAccountDisabled,
  StaffAccountError,
  type StaffAccountErrorCode,
} from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Two events whose staff have the same names ("owner", "manager", "door1"). What
// someone is in one event gives them nothing in the other: not at sign-in, not
// in the app's own checks, not through Better Auth's admin API, and the
// database refuses to put a staff account in any other event. Local database only.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const A_SLUG = "test-roles-a";
const B_SLUG = "test-roles-b";
const PLATFORM = { username: "tcr_platform", password: "platform password 1" };

type Side = {
  event: Event;
  password: string;
  ids: Record<"owner" | "manager" | "door1", string>;
  headers: Record<"owner" | "manager" | "door1", Headers>;
};
let A: Side;
let B: Side;
let platform: Headers;

async function signIn(username: string, password: string) {
  try {
    const { headers } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
    return new Headers({
      cookie: headers
        .getSetCookie()
        .map((line) => line.split(";")[0])
        .join("; "),
    });
  } catch {
    return null;
  }
}

async function makeSide(slug: string, password: string): Promise<Side> {
  const event = await createTestEvent(slug);
  const roles = { owner: EVENT_ROLE.OWNER, manager: EVENT_ROLE.MANAGER, door1: EVENT_ROLE.CHECK_IN } as const;
  const ids = {} as Side["ids"];
  const headers = {} as Side["headers"];
  for (const name of ["owner", "manager", "door1"] as const) {
    ids[name] = await insertStaffAccount(prisma, event, { username: name, password }, roles[name]);
    const signedIn = await signIn(signInUsername(slug, name), password);
    assert.ok(signedIn, `${slug}:${name} signs in`);
    headers[name] = signedIn;
  }
  return { event, password, ids, headers };
}

async function rejectsWith(code: StaffAccountErrorCode, promise: Promise<unknown>) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof StaffAccountError, `expected StaffAccountError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

const bannedOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).banned;
const sessionOf = (headers: Headers) => auth.api.getSession({ headers });

describe("roles stay inside their event", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  before(async () => {
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await upsertAdmin(prisma, PLATFORM);
    A = await makeSide(A_SLUG, "password for event a");
    B = await makeSide(B_SLUG, "password for event b");
    platform = (await signIn(PLATFORM.username, PLATFORM.password))!;
    assert.ok(platform);
  });
  afterEach(() => mock.restoreAll());
  after(async () => {
    await deleteTestEvent(A_SLUG);
    await deleteTestEvent(B_SLUG);
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await prisma.$disconnect();
  });

  describe("signing in", () => {
    it("lets two events each have an owner, a manager and a door1, as different accounts", async () => {
      for (const name of ["owner", "manager", "door1"] as const) assert.notEqual(A.ids[name], B.ids[name]);
      const rows = await prisma.user.findMany({
        where: { displayUsername: "door1", ownerEventId: { in: [A.event.id, B.event.id] } },
        select: { username: true, email: true },
        orderBy: { username: "asc" },
      });
      assert.deepEqual(rows, [
        { username: "test-roles-a:door1", email: "door1@test-roles-a.staff.invalid" },
        { username: "test-roles-b:door1", email: "door1@test-roles-b.staff.invalid" },
      ]);
    });

    it("signs a person in only to their own event, with that event's password", async () => {
      assert.ok(await signIn("test-roles-a:door1", A.password));
      assert.ok(await signIn("test-roles-b:door1", B.password));
      assert.equal(await signIn("test-roles-b:door1", A.password), null, "A's password isn't B's door1's");
      assert.equal(await signIn("test-roles-a:door1", B.password), null);
      assert.equal(await signIn("door1", A.password), null, "no event, no staff account");
      assert.equal(await signIn("test-roles-c:door1", A.password), null, "no such event");
    });

    it("keeps the platform admin's plain username apart from every event's staff", async () => {
      assert.ok(await signIn(PLATFORM.username, PLATFORM.password));
      assert.equal(await signIn(`test-roles-a:${PLATFORM.username}`, PLATFORM.password), null);
    });
  });

  describe("the role a person has", () => {
    it("is their own in their event and nothing at all in another", async () => {
      for (const [side, other] of [
        [A, B],
        [B, A],
      ] as const) {
        const expected = { owner: EVENT_ROLE.OWNER, manager: EVENT_ROLE.MANAGER, door1: EVENT_ROLE.CHECK_IN } as const;
        for (const name of ["owner", "manager", "door1"] as const) {
          const user = (await sessionOf(side.headers[name]))!.user;
          assert.equal(await roleIn(user, side.event.id), expected[name]);
          assert.equal(await roleIn(user, other.event.id), null, `${name} of ${side.event.slug} in ${other.event.slug}`);
        }
      }
    });

    it("is an owner everywhere for the platform super admin, and needs no membership", async () => {
      const user = (await sessionOf(platform))!.user;
      assert.equal(user.role, PLATFORM_ROLE.SUPER_ADMIN);
      assert.equal(await roleIn(user, A.event.id), EVENT_ROLE.OWNER);
      assert.equal(await roleIn(user, B.event.id), EVENT_ROLE.OWNER);
      assert.equal(await prisma.eventMember.count({ where: { userId: user.id } }), 0);
    });

    it("follows the membership at once: taking it away takes the access away", async () => {
      const id = await insertStaffAccount(prisma, A.event, { username: "demoted", password: "demoted password" }, EVENT_ROLE.MANAGER);
      const headers = (await signIn("test-roles-a:demoted", "demoted password"))!;
      const user = (await sessionOf(headers))!.user;
      assert.equal(await roleIn(user, A.event.id), EVENT_ROLE.MANAGER);
      await prisma.eventMember.update({
        where: { eventId_userId: { eventId: A.event.id, userId: id } },
        data: { role: EVENT_ROLE.CHECK_IN },
      });
      assert.equal(await roleIn(user, A.event.id), EVENT_ROLE.CHECK_IN, "the old session sees the new role");
      await rejectsWith("FORBIDDEN", createStaffAccount(headers, A.event, { username: "sneaky", password: "sneaky password" }, EVENT_ROLE.CHECK_IN));
      await prisma.eventMember.delete({ where: { eventId_userId: { eventId: A.event.id, userId: id } } });
      assert.equal(await roleIn(user, A.event.id), null);
    });
  });

  describe("what an event's managers can do to another event's staff", () => {
    const people = ["owner", "manager"] as const;

    it("makes no accounts there: their role isn't theirs in that event", async () => {
      for (const who of people) {
        await rejectsWith("FORBIDDEN", createStaffAccount(A.headers[who], B.event, { username: "intruder", password: "intruder password" }, EVENT_ROLE.CHECK_IN));
      }
      assert.equal(await prisma.user.count({ where: { username: { endsWith: ":intruder" } } }), 0);
    });

    it("disables or resets nothing there, even with the right account id", async () => {
      for (const who of people) {
        await rejectsWith("FORBIDDEN", setStaffAccountDisabled(A.headers[who], B.event, B.ids.door1, true));
        await rejectsWith("FORBIDDEN", resetStaffAccountPassword(A.headers[who], B.event, B.ids.door1, "hijacked password"));
      }
      assert.equal(await bannedOf(B.ids.door1), false);
      assert.ok(await signIn("test-roles-b:door1", B.password), "its password is unchanged");
    });

    it("can't reach another event's account by naming it in their own event either: it isn't there", async () => {
      for (const who of people) {
        await rejectsWith("NOT_FOUND", setStaffAccountDisabled(A.headers[who], A.event, B.ids.door1, true));
        await rejectsWith("NOT_FOUND", resetStaffAccountPassword(A.headers[who], A.event, B.ids.manager, "hijacked password"));
      }
      assert.equal(await bannedOf(B.ids.door1), false);
      assert.equal(await bannedOf(B.ids.manager), false);
      assert.ok(await signIn("test-roles-b:manager", B.password));
    });

    it("sees only their own event's accounts", async () => {
      for (const side of [A, B]) {
        const listed = [...(await listStaffAccounts(side.event.id, "managers")), ...(await listStaffAccounts(side.event.id, EVENT_ROLE.CHECK_IN))];
        assert.deepEqual(listed.map((a) => a.id).sort(), Object.values(side.ids).sort());
      }
    });

    it("disabling an account in one event leaves the same-named account in the other signing in", async () => {
      await setStaffAccountDisabled(A.headers.owner, A.event, A.ids.door1, true);
      assert.equal(await sessionOf(A.headers.door1), null, "A's door1 is signed out");
      assert.equal(await signIn("test-roles-a:door1", A.password), null);
      assert.ok(await signIn("test-roles-b:door1", B.password), "B's door1 is untouched");
      await setStaffAccountDisabled(A.headers.owner, A.event, A.ids.door1, false);
      A.headers.door1 = (await signIn("test-roles-a:door1", A.password))!;
    });
  });

  describe("Better Auth's own admin API", () => {
    it("is refused to every event owner, manager and door account", async () => {
      for (const side of [A, B]) {
        for (const who of ["owner", "manager", "door1"] as const) {
          const headers = side.headers[who];
          const other = side === A ? B : A;
          const label = `${side.event.slug}:${who}`;
          await assert.rejects(auth.api.listUsers({ headers, query: {} }), label);
          await assert.rejects(auth.api.banUser({ headers, body: { userId: other.ids.door1 } }), label);
          await assert.rejects(auth.api.setUserPassword({ headers, body: { userId: other.ids.door1, newPassword: "hijacked password" } }), label);
          await assert.rejects(auth.api.removeUser({ headers, body: { userId: other.ids.door1 } }), label);
          await assert.rejects(auth.api.impersonateUser({ headers, body: { userId: other.ids.owner } }), label);
          await assert.rejects(auth.api.setRole({ headers, body: { userId: side.ids[who], role: PLATFORM_ROLE.SUPER_ADMIN } }), label);
        }
      }
      for (const side of [A, B]) {
        for (const id of Object.values(side.ids)) assert.equal(await bannedOf(id), false);
        assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: side.ids.owner } })).role, PLATFORM_ROLE.USER);
      }
    });

    it("is open to the platform super admin alone", async () => {
      const { users } = await auth.api.listUsers({ headers: platform, query: { limit: 1 } });
      assert.ok(Array.isArray(users));
    });
  });

  describe("what a person may do depends on the event's status", () => {
    const as = async (headers: Headers, event: Event, min: EventRole, write?: boolean) =>
      accessFor(await sessionOf(headers), event, min, { write });
    const withStatus = (event: Event, status: Event["status"]): Event => ({ ...event, status });

    it("reads an ended event but changes only a live one", async () => {
      const live = withStatus(A.event, "PUBLISHED");
      const ended = withStatus(A.event, "ARCHIVED");
      assert.ok(await as(A.headers.owner, live, EVENT_ROLE.MANAGER, true));
      assert.ok(await as(A.headers.owner, ended, EVENT_ROLE.MANAGER), "readable");
      assert.equal(await as(A.headers.owner, ended, EVENT_ROLE.MANAGER, true), null, "not writable, even by its owner");
      assert.equal(await as(platform, ended, EVENT_ROLE.MANAGER, true), null, "nor by the platform admin");
    });

    it("lets a draft be set up by its own staff and the platform Admin, and nobody else", async () => {
      const draft = withStatus(A.event, "DRAFT");
      assert.ok(await as(A.headers.owner, draft, EVENT_ROLE.MANAGER, true), "its owner sets it up");
      assert.ok(await as(platform, draft, EVENT_ROLE.MANAGER, true));
      assert.equal(await as(B.headers.owner, draft, EVENT_ROLE.MANAGER, true), null, "another event's owner can't");
      assert.equal(await as(A.headers.door1, draft, EVENT_ROLE.MANAGER, true), null, "nor its door staff");
    });

    it("asks for the role it was asked for, and for none from a signed-out visitor", async () => {
      assert.equal(await as(A.headers.door1, A.event, EVENT_ROLE.MANAGER), null);
      assert.ok(await as(A.headers.door1, A.event, EVENT_ROLE.CHECK_IN));
      assert.equal(await as(A.headers.manager, A.event, EVENT_ROLE.OWNER), null);
      assert.equal(await as(A.headers.owner, B.event, EVENT_ROLE.CHECK_IN), null, "owner of A, stranger to B");
      assert.equal(await accessFor(null, A.event, EVENT_ROLE.CHECK_IN), null);
      const access = (await as(A.headers.manager, A.event, EVENT_ROLE.CHECK_IN))!;
      assert.equal(access.role, EVENT_ROLE.MANAGER);
      assert.equal(access.event.id, A.event.id);
    });
  });

  describe("the database", () => {
    it("refuses a staff account as a member of any event but its own", async () => {
      await assert.rejects(
        prisma.eventMember.create({ data: { eventId: B.event.id, userId: A.ids.door1, role: EVENT_ROLE.CHECK_IN } }),
        /only be a member of its own event/,
      );
      await assert.rejects(
        prisma.eventMember.update({
          where: { eventId_userId: { eventId: A.event.id, userId: A.ids.door1 } },
          data: { eventId: B.event.id },
        }),
        /only be a member of its own event/,
      );
      assert.equal(await prisma.eventMember.count({ where: { eventId: B.event.id, userId: A.ids.door1 } }), 0);
    });

    it("allows an account that belongs to no event (a future organiser) to be a member of several", async () => {
      const organiser = await prisma.user.create({
        data: { id: "test-organiser", name: "Org", email: "org@roles-test.invalid", username: "tcr_organiser" },
      });
      try {
        for (const side of [A, B]) {
          await prisma.eventMember.create({ data: { eventId: side.event.id, userId: organiser.id, role: EVENT_ROLE.OWNER } });
        }
        assert.equal(await roleIn(organiser, A.event.id), EVENT_ROLE.OWNER);
        assert.equal(await roleIn(organiser, B.event.id), EVENT_ROLE.OWNER);
        // Listed in each event, but not made there, so never changeable from there.
        const listed = (await listStaffAccounts(A.event.id, "managers")).find((a) => a.id === organiser.id);
        assert.equal(listed?.managed, false);
        await rejectsWith("NOT_FOUND", setStaffAccountDisabled(A.headers.owner, A.event, organiser.id, true));
      } finally {
        await prisma.eventMember.deleteMany({ where: { userId: organiser.id } });
        await prisma.user.delete({ where: { id: organiser.id } });
      }
    });

    describe("the people behind an event's records", () => {
      const TABLE = 7;
      let guestId: string;
      before(async () => {
        await prisma.host.create({
          data: {
            id: "test-roles-host-b",
            eventId: B.event.id,
            slug: "host",
            name: "Roles Family",
            capacity: 4,
            tables: { create: [{ number: TABLE, capacity: 4, cardType: "PHYSICAL" }] },
          },
        });
        guestId = (
          await prisma.guest.create({
            data: {
              eventId: B.event.id,
              name: "Roles Guest",
              normalizedName: "rolesguest",
              email: "g@roles-test.invalid",
              invitedBy: "test-roles-host-b",
              status: "APPROVED",
              tableNumber: TABLE,
              checkInToken: "RRRRRRRRRRRRRRRRRRRRRRRR",
            },
          })
        ).id;
      });

      it("refuses checking a guest in by another event's staff, and accepts their own event's and the platform admin's", async () => {
        const checkIn = (userId: string) =>
          prisma.guest.update({ where: { id: guestId }, data: { checkedInAt: new Date(), checkedInBy: userId } });
        await assert.rejects(checkIn(A.ids.owner), /belongs to its event/);
        await assert.rejects(checkIn(A.ids.door1), /belongs to its event/);
        assert.equal((await prisma.guest.findUniqueOrThrow({ where: { id: guestId } })).checkedInBy, null, "nothing recorded");

        const platformId = (await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } })).id;
        for (const who of [B.ids.door1, platformId]) {
          await checkIn(who);
          assert.equal((await prisma.guest.findUniqueOrThrow({ where: { id: guestId } })).checkedInBy, who);
        }
      });

      it("keeps the record when the person later leaves the event, since only a change of person is checked", async () => {
        const id = await insertStaffAccount(prisma, B.event, { username: "leaver", password: "leaver password 1" }, EVENT_ROLE.CHECK_IN);
        await prisma.guest.update({ where: { id: guestId }, data: { checkedInAt: new Date(), checkedInBy: id } });
        await prisma.eventMember.delete({ where: { eventId_userId: { eventId: B.event.id, userId: id } } });
        // Some other change to the same guest is fine.
        await prisma.guest.update({ where: { id: guestId }, data: { cardStatus: "SENT" } });
        assert.equal((await prisma.guest.findUniqueOrThrow({ where: { id: guestId } })).checkedInBy, id);
      });

      it("refuses counting printed cards, or undoing a count, by another event's staff", async () => {
        const count = (extra: object) =>
          prisma.physicalArrival.create({ data: { eventId: B.event.id, tableNumber: TABLE, count: 1, recordedBy: B.ids.door1, ...extra } });
        await assert.rejects(count({ recordedBy: A.ids.door1 }), /belongs to the event/);
        const entry = await count({});
        await assert.rejects(
          prisma.physicalArrival.update({ where: { id: entry.id }, data: { undoneAt: new Date(), undoneBy: A.ids.manager } }),
          /belongs to the event/,
        );
        await prisma.physicalArrival.update({ where: { id: entry.id }, data: { undoneAt: new Date(), undoneBy: B.ids.manager } });
      });

      it("keeps a staff account's name and event together, and an event's address fixed", async () => {
        await assert.rejects(
          prisma.user.update({ where: { id: A.ids.door1 }, data: { username: "test-roles-b:door1" } }),
          /must start with its event/,
        );
        await assert.rejects(
          prisma.user.update({ where: { id: A.ids.door1 }, data: { ownerEventId: B.event.id } }),
          /must start with its event|only be a member of its own event/,
        );
        await assert.rejects(prisma.event.update({ where: { id: A.event.id }, data: { slug: "test-roles-renamed" } }), /address never changes/);
        const row = await prisma.user.findUniqueOrThrow({ where: { id: A.ids.door1 } });
        assert.deepEqual([row.username, row.ownerEventId], ["test-roles-a:door1", A.event.id]);
        assert.ok(await signIn("test-roles-a:door1", A.password), "still signs in");
      });
    });

    it("goes away with its event's staff, not the other event's", async () => {
      const gone = await createTestEvent("test-roles-gone");
      const id = await insertStaffAccount(prisma, gone, { username: "door1", password: "gone password 1" }, EVENT_ROLE.CHECK_IN);
      assert.ok(await prisma.user.findUnique({ where: { id } }));
      await deleteTestEvent("test-roles-gone");
      assert.equal(await prisma.user.findUnique({ where: { id } }), null);
      assert.ok(await signIn("test-roles-a:door1", A.password), "A's door1 is still there");
    });
  });
});
