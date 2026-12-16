import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";

import {
  changeEventStatusAction,
  resetOwnerPasswordAction,
  setEventEmailAction,
  setOwnerDisabledAction,
} from "@/lib/actions/admin";
import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { getEvent } from "@/lib/data/events";
import { listEventsForAdmin, recentlyChangedLiveEvents } from "@/lib/data/platform";
import type { Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { createTestEvent, deleteTestEvent } from "./test-event";

// The Admin console (stage 7a): every event, its status and email switch, and
// its owners' accounts. Real signed-in people run the real actions.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const SLUG = "test-console";
const OTHER = "test-console-other";
const PASSWORD = "console password 1";
const PLATFORM = { username: "tco_platform", password: "platform password 1" };

async function signIn(username: string, password: string): Promise<Headers | null> {
  try {
    const { headers } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
    return new Headers({ cookie: headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });
  } catch {
    return null;
  }
}

describe("the Admin console", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;
  let other: Event;
  const ids = {} as Record<"owner" | "manager" | "door" | "otherOwner", string>;
  const people = {} as Record<"owner" | "manager" | "door" | "otherOwner" | "platform", Headers>;
  let ownerPassword = PASSWORD;
  const fresh = async (e = event) => (await getEvent(e.id))!;
  const seenOf = async (e = event) => (await fresh(e)).updatedAt.toISOString();

  before(async () => {
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await upsertAdmin(prisma, PLATFORM);
    event = await createTestEvent(SLUG, { status: "DRAFT", name: "Console Party", emailEnabled: false });
    other = await createTestEvent(OTHER, { status: "PUBLISHED" });
    ids.owner = await insertStaffAccount(prisma, event, { username: "owner", password: PASSWORD }, EVENT_ROLE.OWNER);
    ids.manager = await insertStaffAccount(prisma, event, { username: "manager", password: PASSWORD }, EVENT_ROLE.MANAGER);
    ids.door = await insertStaffAccount(prisma, event, { username: "door", password: PASSWORD }, EVENT_ROLE.CHECK_IN);
    ids.otherOwner = await insertStaffAccount(prisma, other, { username: "owner", password: PASSWORD }, EVENT_ROLE.OWNER);
    people.door = (await signIn(signInUsername(SLUG, "door"), PASSWORD))!;
    people.otherOwner = (await signIn(signInUsername(OTHER, "owner"), PASSWORD))!;
    people.owner = (await signIn(signInUsername(SLUG, "owner"), PASSWORD))!;
    people.manager = (await signIn(signInUsername(SLUG, "manager"), PASSWORD))!;
    people.platform = (await signIn(PLATFORM.username, PLATFORM.password))!;
  });
  after(async () => {
    await deleteTestEvent(SLUG);
    await deleteTestEvent(OTHER);
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await prisma.$disconnect();
  });

  it("lists every event with its owners, and finds one by name or address", async () => {
    const { events: found, more } = await listEventsForAdmin("console party");
    assert.deepEqual(found.map((e) => e.slug), [SLUG]);
    assert.equal(more, false);
    assert.deepEqual(found[0].owners.map((o) => o.username), ["owner"], "owners only, not managers");
    assert.deepEqual((await listEventsForAdmin(OTHER)).events.map((e) => e.slug), [OTHER]);
    assert.deepEqual((await listEventsForAdmin("x".repeat(500))).events, [], "a long search is cut to 80 characters, not refused");
    assert.ok((await listEventsForAdmin(`  ${SLUG.toUpperCase()}  `)).events.some((e) => e.slug === SLUG), "the address too, without case");
  });

  it("lets nobody but the platform Admin change an event or an owner, its own owner included", async () => {
    for (const who of [people.owner, people.manager, people.door, people.otherOwner, null]) {
      assert.equal((await asPerson(who, async () => changeEventStatusAction(event.id, await seenOf(), "publish"))).ok, false);
      assert.equal((await asPerson(who, async () => setEventEmailAction(event.id, await seenOf(), true))).ok, false);
      assert.equal((await asPerson(who, () => resetOwnerPasswordAction(event.id, ids.owner))).ok, false);
      assert.equal((await asPerson(who, () => setOwnerDisabledAction(event.id, ids.owner, true))).ok, false);
    }
    const now = await fresh();
    assert.deepEqual([now.status, now.emailEnabled], ["DRAFT", false]);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } })).banned, false, "the owner wasn't disabled");
    assert.ok(await signIn(signInUsername(SLUG, "owner"), PASSWORD), "and still signs in with their own password");
  });

  it("publishes, ends and reopens an event, only as the Admin saw it", async () => {
    const looked = await seenOf();
    await prisma.event.update({ where: { id: event.id }, data: { venue: "Changed meanwhile" } });
    const stale = await asPerson(people.platform, () => changeEventStatusAction(event.id, looked, "publish"));
    assert.match(stale.message, /changed since you looked/);
    assert.equal((await fresh()).status, "DRAFT");

    assert.equal((await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), "publish"))).ok, true);
    assert.equal((await fresh()).status, "PUBLISHED");
    assert.equal((await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), "publish"))).ok, false, "already live");
    assert.equal((await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), "end"))).ok, true);
    assert.equal((await fresh()).status, "ARCHIVED");
    assert.equal((await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), "publish"))).ok, true, "reopened");
    const sameAgain = await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), "publish"));
    assert.match(sameAgain.message, /doesn't apply/, "publishing a live event is refused for what it is, not as a change");
    assert.match((await asPerson(people.platform, () => changeEventStatusAction("00000000-0000-4000-8000-0000000000ff", new Date().toISOString(), "end"))).message, /isn't waiting|couldn't|doesn't/);
    for (const bad of ["delete", "DRAFT", "__proto__", 3]) {
      assert.equal((await asPerson(people.platform, async () => changeEventStatusAction(event.id, await seenOf(), bad))).ok, false, String(bad));
    }
  });

  it("switches email to guests, and lists a live event that changed lately", async () => {
    assert.equal((await asPerson(people.platform, async () => setEventEmailAction(event.id, await seenOf(), true))).ok, true);
    assert.equal((await fresh()).emailEnabled, true);
    assert.equal((await asPerson(people.platform, async () => setEventEmailAction(event.id, await seenOf(), "yes"))).ok, false);
    assert.ok((await recentlyChangedLiveEvents(7)).some((e) => e.id === event.id));
    await prisma.event.update({ where: { id: other.id }, data: { status: "ARCHIVED" } });
    const was = (await fresh(other)).emailEnabled;
    const ended = await asPerson(people.platform, async () => setEventEmailAction(other.id, await seenOf(other), !was));
    assert.equal(ended.ok, false, "an ended event's email can't be switched");
    assert.equal((await fresh(other)).emailEnabled, was);
    await prisma.event.update({ where: { id: other.id }, data: { status: "PUBLISHED" } });
  });

  it("resets an owner's password: the new one works, the old one doesn't, and they're signed out", async () => {
    const result = await asPerson(people.platform, () => resetOwnerPasswordAction(event.id, ids.owner));
    assert.ok(result.ok && "password" in result);
    assert.match(result.password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    ownerPassword = result.password;
    assert.equal(await prisma.session.count({ where: { userId: ids.owner } }), 0, "signed out everywhere");
    assert.equal(await signIn(signInUsername(SLUG, "owner"), PASSWORD), null);
    assert.ok(await signIn(signInUsername(SLUG, "owner"), result.password));
  });

  it("only touches owners of that event: not a manager, another event's owner, or an Admin", async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } });
    // Even an Admin with an owner's membership row in the event is never touched from here.
    await prisma.eventMember.create({ data: { eventId: event.id, userId: admin.id, role: EVENT_ROLE.OWNER } });
    for (const [eventId, userId] of [[event.id, ids.manager], [event.id, ids.otherOwner], [other.id, ids.owner], [event.id, admin.id], ["x", ids.owner]]) {
      assert.equal((await asPerson(people.platform, () => resetOwnerPasswordAction(eventId, userId))).ok, false, `${eventId} ${userId}`);
      assert.equal((await asPerson(people.platform, () => setOwnerDisabledAction(eventId, userId, true))).ok, false);
    }
    assert.ok(await signIn(signInUsername(SLUG, "manager"), PASSWORD), "the manager's password is untouched");
    assert.ok(await signIn(PLATFORM.username, PLATFORM.password), "the Admin's too");
    await prisma.eventMember.delete({ where: { eventId_userId: { eventId: event.id, userId: admin.id } } });
  });

  it("never touches an owner whose account belongs to another event (or to none)", async () => {
    const loose = await prisma.user.create({ data: { id: "test-console-loose", name: "Loose", email: "loose@console.test" } });
    await prisma.eventMember.create({ data: { eventId: event.id, userId: loose.id, role: EVENT_ROLE.OWNER } });
    try {
      assert.equal((await asPerson(people.platform, () => resetOwnerPasswordAction(event.id, loose.id))).ok, false);
      assert.equal((await asPerson(people.platform, () => setOwnerDisabledAction(event.id, loose.id, true))).ok, false);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: loose.id } })).banned, false);
    } finally {
      await prisma.eventMember.deleteMany({ where: { userId: loose.id } });
      await prisma.user.delete({ where: { id: loose.id } });
    }
  });

  it("gives a password to an owner who had none (no credential account yet)", async () => {
    const door = await prisma.user.findUniqueOrThrow({ where: { id: ids.door } });
    await prisma.eventMember.update({ where: { eventId_userId: { eventId: event.id, userId: door.id } }, data: { role: EVENT_ROLE.OWNER } });
    await prisma.account.deleteMany({ where: { userId: door.id } });
    const result = await asPerson(people.platform, () => resetOwnerPasswordAction(event.id, door.id));
    assert.ok(result.ok && "password" in result);
    assert.ok(await signIn(signInUsername(SLUG, "door"), result.password));
  });

  it("disables an owner (who can't sign in) and enables them again", async () => {
    assert.equal((await asPerson(people.platform, () => setOwnerDisabledAction(event.id, ids.owner, true))).ok, true);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } });
    assert.equal(user.banned, true);
    assert.equal(await prisma.session.count({ where: { userId: ids.owner } }), 0);
    assert.equal(await signIn(signInUsername(SLUG, "owner"), ownerPassword), null, "can't sign in while disabled");
    assert.equal((await asPerson(people.platform, () => setOwnerDisabledAction(event.id, ids.owner, false))).ok, true);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } })).banned, false);
    assert.ok(await signIn(signInUsername(SLUG, "owner"), ownerPassword), "and can again once enabled");
  });
});

describe("the console's pages", () => {
  it("check for the platform Admin before anything is read: each page's data is read inside AdminShell", () => {
    const shell = readFileSync("components/app/admin/admin-shell.tsx", "utf8");
    assert.match(shell, /const session = await requirePlatformAdmin\(\);/);
    assert.ok(shell.indexOf("requirePlatformAdmin()") < shell.indexOf("{children}"));
    for (const [file, reader] of [
      ["components/app/admin/admin-home.tsx", "listPublishRequests()"],
      ["components/app/admin/admin-events.tsx", "listEventsForAdmin("],
      ["components/app/admin/admin-event.tsx", "getEventForAdmin("],
    ] as const) {
      const source = readFileSync(file, "utf8");
      const page = source.slice(0, source.indexOf("async function"));
      assert.match(page, /<AdminShell current=/, `${file} wraps its page in AdminShell`);
      assert.ok(!page.includes(reader), `${file} reads nothing outside AdminShell`);
      assert.ok(source.indexOf(reader) > source.indexOf("async function"), `${file} reads inside the component AdminShell renders`);
    }
  });
});
