import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it, mock } from "node:test";

import {
  addAdminAction,
  deleteInviteAction,
  deleteOldDraftAction,
  resetAdminPasswordAction,
  setAdminDisabledAction,
} from "@/lib/actions/admin";
import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { listOldDrafts, OLD_DRAFT_DAYS } from "@/lib/data/platform";
import { setAdminDisabled } from "@/lib/data/platform-admins";
import type { Event } from "@/lib/generated/prisma/client";
import { createInvite } from "@/lib/invites";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE, PLATFORM_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { fakeEmailClient } from "./fake-email";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Stage 7d: the platform's own Admins, deleting old drafts, and deleting invites.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const MAIN = { username: "tad_main", password: "admin password 1" };
const NEW_ADMINS = ["tad_second", "tad_third", "tad_fourth"];
const PREFIX = "test-drafts";
const OWNER_PASSWORD = "owner password 1";

async function signIn(username: string, password: string): Promise<Headers | null> {
  try {
    const { headers } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
    return new Headers({ cookie: headers.getSetCookie().map((l) => l.split(";")[0]).join("; ") });
  } catch {
    return null;
  }
}

/** Makes an event's updatedAt look this many days old (an update through Prisma would set it to now). */
const age = (eventId: string, days: number) =>
  prisma.$executeRaw`UPDATE events SET updated_at = now() - make_interval(days => ${days}) WHERE id = ${eventId}::uuid`;

describe("Admins, old drafts and invites", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let admin: Headers;
  let owner: Headers;
  const cleanup = async () => {
    for (const { slug } of await prisma.event.findMany({ where: { slug: { startsWith: PREFIX } }, select: { slug: true } })) await deleteTestEvent(slug);
    await prisma.organiserInvite.deleteMany({ where: { email: { endsWith: "@drafts.test" } } });
    await prisma.user.deleteMany({ where: { username: { in: [MAIN.username, ...NEW_ADMINS] } } });
  };

  before(async () => {
    await cleanup();
    await upsertAdmin(prisma, MAIN);
    admin = (await signIn(MAIN.username, MAIN.password))!;
    const event = await createTestEvent(`${PREFIX}-owned`);
    await insertStaffAccount(prisma, event, { username: "owner", password: OWNER_PASSWORD }, EVENT_ROLE.OWNER);
    owner = (await signIn(signInUsername(`${PREFIX}-owned`, "owner"), OWNER_PASSWORD))!;
    mock.method(console, "error", () => {});
  });
  after(async () => {
    mock.restoreAll();
    await cleanup();
    await prisma.$disconnect();
  });

  describe("other Admins", () => {
    let secondPassword = "";

    it("are managed by platform Admins only", async () => {
      for (const who of [owner, null]) {
        assert.equal((await asPerson(who, () => addAdminAction("tad_sneaky"))).ok, false);
        const mainId = (await prisma.user.findUniqueOrThrow({ where: { username: MAIN.username } })).id;
        assert.equal((await asPerson(who, () => resetAdminPasswordAction(mainId))).ok, false);
        assert.equal((await asPerson(who, () => setAdminDisabledAction(mainId, true))).ok, false);
      }
      assert.equal(await prisma.user.count({ where: { username: "tad_sneaky" } }), 0);
      assert.ok(await signIn(MAIN.username, MAIN.password), "the Admin's password is unchanged");
    });

    it("adds an Admin with a first password that signs in at /login with no event", async () => {
      const result = await asPerson(admin, () => addAdminAction("tad_second"));
      assert.ok(result.ok && "password" in result);
      secondPassword = result.password;
      const user = await prisma.user.findUniqueOrThrow({ where: { username: "tad_second" } });
      assert.deepEqual([user.role, user.ownerEventId], [PLATFORM_ROLE.SUPER_ADMIN, null]);
      assert.ok(await signIn("tad_second", secondPassword));
    });

    it("refuses a taken or malformed username", async () => {
      assert.match((await asPerson(admin, () => addAdminAction("TAD_SECOND"))).message, /already taken/);
      for (const bad of ["x", "has space", "ev:name", "", 7]) assert.equal((await asPerson(admin, () => addAdminAction(bad))).ok, false, String(bad));
    });

    it("resets an Admin's password: the old one stops working and they're signed out", async () => {
      const id = (await prisma.user.findUniqueOrThrow({ where: { username: "tad_second" } })).id;
      const result = await asPerson(admin, () => resetAdminPasswordAction(id));
      assert.ok(result.ok && "password" in result);
      assert.equal(await prisma.session.count({ where: { userId: id } }), 0);
      assert.equal(await signIn("tad_second", secondPassword), null);
      assert.ok(await signIn("tad_second", result.password));
      const ownerId = (await prisma.user.findUniqueOrThrow({ where: { username: signInUsername(`${PREFIX}-owned`, "owner") } })).id;
      assert.equal((await asPerson(admin, () => resetAdminPasswordAction(ownerId))).ok, false, "not an Admin");
    });

    it("never resets your own password (it would sign you out before you saw it)", async () => {
      const mainId = (await prisma.user.findUniqueOrThrow({ where: { username: MAIN.username } })).id;
      assert.match((await asPerson(admin, () => resetAdminPasswordAction(mainId))).message, /your own password/);
      assert.ok(await signIn(MAIN.username, MAIN.password), "unchanged");
    });

    it("never disables yourself; disables another, who is then refused at once and can't sign in; enables them again", async () => {
      const mainId = (await prisma.user.findUniqueOrThrow({ where: { username: MAIN.username } })).id;
      assert.match((await asPerson(admin, () => setAdminDisabledAction(mainId, true))).message, /your own/);
      const secondId = (await prisma.user.findUniqueOrThrow({ where: { username: "tad_second" } })).id;
      const reset = (await asPerson(admin, () => resetAdminPasswordAction(secondId))) as { password: string };
      const second = (await signIn("tad_second", reset.password))!;
      assert.equal((await asPerson(second, () => addAdminAction("tad_third"))).ok, true, "working before");
      assert.equal((await asPerson(admin, () => setAdminDisabledAction(secondId, true))).ok, true);
      assert.equal((await asPerson(second, () => addAdminAction("tad_fourth"))).ok, false, "their session is refused at once");
      assert.equal(await signIn("tad_second", reset.password), null, "and they can't sign in");
      assert.equal((await asPerson(admin, () => setAdminDisabledAction(secondId, false))).ok, true);
      assert.ok(await signIn("tad_second", reset.password));
    });

    it("lets only one of two Admins disabling each other at the same moment win: the other is disabled by then", async () => {
      const secondId = (await prisma.user.findUniqueOrThrow({ where: { username: "tad_second" } })).id;
      const thirdId = (await prisma.user.findUniqueOrThrow({ where: { username: "tad_third" } })).id;
      const results = await Promise.allSettled([setAdminDisabled(thirdId, true, secondId), setAdminDisabled(secondId, true, thirdId)]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.match(lost.reason.message, /can't do that any more/);
      assert.equal(await prisma.user.count({ where: { id: { in: [secondId, thirdId] }, banned: false } }), 1);
      await prisma.user.updateMany({ where: { id: { in: [secondId, thirdId] } }, data: { banned: false } });
    });
  });

  describe("old drafts", () => {
    let old: Event;
    const others = {} as Record<"fresh" | "guest" | "asked" | "live" | "help" | "signedIn", Event>;
    const seenOf = async (e: Event) => (await prisma.event.findUniqueOrThrow({ where: { id: e.id } })).updatedAt.toISOString();

    before(async () => {
      old = await createTestEvent(`${PREFIX}-old`, { status: "DRAFT" });
      for (const key of ["fresh", "guest", "asked", "help", "signedIn"] as const) others[key] = await createTestEvent(`${PREFIX}-${key.toLowerCase()}`, { status: "DRAFT" });
      others.live = await createTestEvent(`${PREFIX}-live`, { status: "PUBLISHED" });
      // The one to delete has the works: hosts with tables, a manager and a door account, and a reset code.
      await insertStaffAccount(prisma, old, { username: "owner", password: OWNER_PASSWORD }, EVENT_ROLE.OWNER);
      const manager = await insertStaffAccount(prisma, old, { username: "manager", password: OWNER_PASSWORD }, EVENT_ROLE.MANAGER);
      await insertStaffAccount(prisma, old, { username: "door", password: OWNER_PASSWORD }, EVENT_ROLE.CHECK_IN);
      await prisma.ownerResetCode.create({ data: { userId: manager, codeHash: "a".repeat(64), expiresAt: new Date(Date.now() + 60000) } });
      await prisma.host.create({ data: { id: `${PREFIX}-old-host`, eventId: old.id, slug: "h", name: "H", capacity: 2, tables: { create: [{ number: 1, capacity: 2 }] } } });
      await prisma.table.create({ data: { eventId: old.id, number: 2, capacity: 2 } });
      // The others each have a reason to stay.
      await prisma.host.create({ data: { id: `${PREFIX}-host`, eventId: others.guest.id, slug: "h", name: "H", capacity: 1, tables: { create: [{ number: 1, capacity: 1 }] } } });
      await prisma.guest.create({ data: { eventId: others.guest.id, name: "G", normalizedName: "g", email: "g@drafts.test", invitedBy: `${PREFIX}-host` } });
      await prisma.event.update({ where: { id: others.asked.id }, data: { publishRequestedAt: new Date() } });
      await prisma.invitationSupportRequest.create({ data: { eventId: others.help.id, name: "N", email: "n@drafts.test", issueType: "OTHER", message: "help" } });
      await insertStaffAccount(prisma, others.signedIn, { username: "owner", password: OWNER_PASSWORD }, EVENT_ROLE.OWNER);
      await signIn(signInUsername(`${PREFIX}-signedin`, "owner"), OWNER_PASSWORD); // set up hosts lately, say
      for (const e of [old, others.guest, others.asked, others.live, others.help, others.signedIn]) await age(e.id, OLD_DRAFT_DAYS + 5);
    });

    it("lists only drafts nobody changed or signed in to for a month, with no guests, help requests or request to publish", async () => {
      const slugs = (await listOldDrafts()).map((d) => d.slug).filter((s) => s.startsWith(PREFIX));
      assert.deepEqual(slugs, [`${PREFIX}-old`]);
    });

    it("can't be deleted by anyone but the platform Admin, nor when it changed since the Admin looked", async () => {
      for (const who of [owner, null]) assert.equal((await asPerson(who, async () => deleteOldDraftAction(old.id, await seenOf(old)))).ok, false);
      const stale = new Date(Date.now() - 1000).toISOString();
      assert.match((await asPerson(admin, () => deleteOldDraftAction(old.id, stale))).message, /changed/);
      for (const e of Object.values(others)) {
        assert.match((await asPerson(admin, async () => deleteOldDraftAction(e.id, await seenOf(e)))).message, /changed|got guests/, e.slug);
      }
      assert.ok(await prisma.event.findUnique({ where: { id: old.id } }), "nothing was deleted");
    });

    it("deletes it with its hosts, tables and every staff account (codes and all), keeps the invite that made it, and frees its address", async () => {
      const { invite } = await createInvite("made@drafts.test", null, { client: fakeEmailClient().client });
      await prisma.organiserInvite.update({ where: { id: invite.id }, data: { usedAt: new Date(), eventId: old.id } });
      await age(old.id, OLD_DRAFT_DAYS + 5);
      const staffIds = (await prisma.user.findMany({ where: { ownerEventId: old.id }, select: { id: true } })).map((u) => u.id);
      assert.equal(staffIds.length, 3);
      assert.equal((await asPerson(admin, async () => deleteOldDraftAction(old.id, await seenOf(old)))).ok, true);
      assert.equal(await prisma.event.count({ where: { id: old.id } }), 0);
      assert.equal(await prisma.table.count({ where: { eventId: old.id } }), 0);
      assert.equal(await prisma.host.count({ where: { eventId: old.id } }), 0);
      assert.equal(await prisma.user.count({ where: { id: { in: staffIds } } }), 0, "its accounts went with it");
      assert.equal(await prisma.ownerResetCode.count({ where: { userId: { in: staffIds } } }), 0);
      assert.ok(await prisma.user.findUnique({ where: { username: MAIN.username } }), "a platform Admin is untouched");
      const kept = await prisma.organiserInvite.findUniqueOrThrow({ where: { id: invite.id } });
      assert.deepEqual([kept.eventId, Boolean(kept.usedAt)], [null, true]);
      assert.ok(await createTestEvent(`${PREFIX}-old`), "the address can be used again");
    });
  });

  describe("deleting invites", () => {
    it("deletes only an invite that ran out or was cancelled, and only for an Admin", async () => {
      const make = async (email: string) => (await createInvite(email, null, { client: fakeEmailClient().client })).invite;
      const waiting = await make("waiting@drafts.test");
      const cancelled = await make("cancelled@drafts.test");
      await prisma.organiserInvite.update({ where: { id: cancelled.id }, data: { cancelledAt: new Date() } });
      const expired = await make("expired@drafts.test");
      await prisma.organiserInvite.update({ where: { id: expired.id }, data: { sentAt: new Date(Date.now() - 20 * 86400000), expiresAt: new Date(Date.now() - 1000) } });
      const used = await make("used@drafts.test");
      await prisma.organiserInvite.update({ where: { id: used.id }, data: { usedAt: new Date() } });

      for (const who of [owner, null]) assert.equal((await asPerson(who, () => deleteInviteAction(cancelled.id))).ok, false);
      for (const kept of [waiting, used]) assert.equal((await asPerson(admin, () => deleteInviteAction(kept.id))).ok, false);
      for (const gone of [cancelled, expired]) assert.equal((await asPerson(admin, () => deleteInviteAction(gone.id))).ok, true);
      assert.deepEqual(
        (await prisma.organiserInvite.findMany({ where: { email: { endsWith: "@drafts.test" }, id: { in: [waiting.id, cancelled.id, expired.id, used.id] } }, select: { email: true } }))
          .map((i) => i.email)
          .sort(),
        ["used@drafts.test", "waiting@drafts.test"],
      );
    });
  });
});

describe("the new console pages", () => {
  it("read their data only inside AdminShell", () => {
    for (const [file, reader] of [
      ["components/app/admin/admin-admins.tsx", "listAdmins("],
      ["components/app/admin/admin-drafts.tsx", "listOldDrafts("],
      ["components/app/admin/admin-invites.tsx", "listInvites("],
    ] as const) {
      const source = readFileSync(file, "utf8");
      const page = source.slice(0, source.indexOf("async function"));
      assert.match(page, /<AdminShell current=/, file);
      assert.ok(!page.includes(reader) && source.indexOf(reader) > source.indexOf("async function"), file);
    }
  });
});
