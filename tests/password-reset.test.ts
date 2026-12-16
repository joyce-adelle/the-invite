import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson, flushAfter, sentTo } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, it, mock } from "node:test";

import { requestResetCodeAction, resetPasswordAction } from "@/lib/actions/password-reset";
import { auth } from "@/lib/auth";
import type { Event } from "@/lib/generated/prisma/client";
import { codeHash, CODES_PER_HOUR, MAX_TRIES, requestResetCode, resetWithCode, WRONG_TRIES_PER_DAY } from "@/lib/password-reset";
import { allow, clientAddress, resetLimits } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { CODE_REFUSED, CODE_SENT } from "@/lib/validation/password-reset";
import { fakeEmailClient, rejected } from "./fake-email";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Forgotten passwords (stage 7c): a 6-digit code to an owner's verified email.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const SLUG = "test-reset";
const OTHER = "test-reset-other";
const PASSWORD = "reset password 1";

const signsIn = async (name: string, password: string, slug = SLUG) => {
  try {
    await auth.api.signInUsername({ body: { username: signInUsername(slug, name), password } });
    return true;
  } catch {
    return false;
  }
};

describe("the caller's address for the per-address limit", () => {
  it("can't be chosen by the caller through the start of x-forwarded-for", () => {
    const h = (init: Record<string, string>) => new Headers(init);
    assert.equal(clientAddress(h({ "x-forwarded-for": "1.1.1.1, 203.0.113.5" }), {}), "203.0.113.5", "the nearest proxy's entry");
    assert.equal(clientAddress(h({ "x-real-ip": "198.51.100.2", "x-forwarded-for": "1.1.1.1" }), {}), "198.51.100.2");
    assert.equal(clientAddress(h({ "x-vercel-forwarded-for": "192.0.2.7", "x-forwarded-for": "1.1.1.1" }), { CLIENT_IP_HEADER: "x-vercel-forwarded-for" }), "192.0.2.7");
    assert.equal(clientAddress(h({}), {}), "unknown");
  });

  it("keeps a bounded number of addresses", () => {
    resetLimits();
    for (let i = 0; i < 10_050; i++) allow(`k${i}`, 5, 60_000);
    assert.equal(allow("k0", 1, 60_000), true, "the oldest were dropped, so this one starts afresh");
    resetLimits();
  });
});

describe("forgotten passwords", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;
  const ids = {} as Record<"owner" | "unverified" | "manager" | "door" | "otherOwner", string>;

  /** Asks for a code for `name` and returns it as the email would show it. */
  async function codeFor(name: string, slug = SLUG) {
    const { client, calls } = fakeEmailClient();
    const outcome = await requestResetCode(slug, name, { client });
    const code = calls[0]?.payload.text.match(/\b\d{6}\b/)?.[0];
    return { outcome, code, calls };
  }

  before(async () => {
    process.env.EMAIL_FROM ??= "TheInvite <test@example.test>";
    event = await createTestEvent(SLUG, { status: "DRAFT" });
    const other = await createTestEvent(OTHER);
    for (const [name, role] of [["owner", EVENT_ROLE.OWNER], ["unverified", EVENT_ROLE.OWNER], ["manager", EVENT_ROLE.MANAGER], ["door", EVENT_ROLE.CHECK_IN]] as const) {
      ids[name] = await insertStaffAccount(prisma, event, { username: name, password: PASSWORD }, role);
    }
    await prisma.user.update({ where: { id: ids.owner }, data: { contactEmail: "owner@reset.test", contactEmailVerified: true } });
    await prisma.user.update({ where: { id: ids.unverified }, data: { contactEmail: "unverified@reset.test" } });
    for (const name of ["manager", "door"] as const) {
      await prisma.user.update({ where: { id: ids[name] }, data: { contactEmail: `${name}@reset.test`, contactEmailVerified: true } });
    }
    ids.otherOwner = await insertStaffAccount(prisma, other, { username: "owner", password: PASSWORD }, EVENT_ROLE.OWNER);
    await prisma.user.update({ where: { id: ids.otherOwner }, data: { contactEmail: "other@reset.test", contactEmailVerified: true } });
    mock.method(console, "error", () => {});
  });
  beforeEach(async () => {
    resetLimits();
    await prisma.ownerResetCode.deleteMany({ where: { user: { ownerEventId: { in: [event.id, (await prisma.event.findUniqueOrThrow({ where: { slug: OTHER } })).id] } } } });
    // Everyone back to the shared test password.
    const shared = (await prisma.account.findFirstOrThrow({ where: { userId: ids.unverified } })).password;
    await prisma.account.updateMany({ where: { userId: { in: [ids.owner, ids.otherOwner] }, providerId: "credential" }, data: { password: shared } });
  });
  after(async () => {
    mock.restoreAll();
    await deleteTestEvent(SLUG);
    await deleteTestEvent(OTHER);
    await prisma.$disconnect();
  });

  it("emails a 6-digit code to an owner's verified address, and keeps only a keyed hash of it", async () => {
    const { outcome, code, calls } = await codeFor("owner");
    assert.equal(outcome, "sent");
    assert.equal(calls[0].payload.to, "owner@reset.test");
    assert.match(code!, /^\d{6}$/);
    assert.ok(calls[0].payload.html.includes(code!));
    const row = await prisma.ownerResetCode.findFirstOrThrow({ where: { userId: ids.owner } });
    assert.equal(row.codeHash, codeHash(ids.owner, code!), "an HMAC keyed with the app's secret");
    assert.notEqual(row.codeHash, createHash("sha256").update(`${ids.owner}:${code}`).digest("hex"), "not a plain hash anyone could recompute");
    assert.notEqual(codeHash(ids.owner, code!), codeHash(ids.otherOwner, code!), "bound to the account");
    assert.equal(Math.round((row.expiresAt.getTime() - row.createdAt.getTime()) / 60000), 10);
  });

  it("sends nothing to a manager, a door account, an owner without a verified email, a disabled owner, or a stranger's name", async () => {
    await prisma.user.update({ where: { id: ids.owner }, data: { banned: true } });
    try {
      for (const [name, slug] of [["manager", SLUG], ["door", SLUG], ["unverified", SLUG], ["owner", SLUG], ["nobody", SLUG], ["owner", "test-reset-missing"], ["manager", OTHER]]) {
        const { outcome, calls } = await codeFor(name, slug);
        assert.equal(outcome, "not-eligible", `${slug}:${name}`);
        assert.equal(calls.length, 0);
      }
    } finally {
      await prisma.user.update({ where: { id: ids.owner }, data: { banned: false } });
    }
    assert.equal(await prisma.ownerResetCode.count({ where: { user: { ownerEventId: event.id } } }), 0);
  });

  it(`sends at most ${CODES_PER_HOUR} codes an hour`, async () => {
    for (let i = 0; i < CODES_PER_HOUR; i++) assert.equal((await codeFor("owner")).outcome, "sent");
    const over = await codeFor("owner");
    assert.deepEqual([over.outcome, over.calls.length], ["too-many", 0]);
  });

  it("sets a new password with the right code: the old one stops working, sessions end, the code can't be used again", async () => {
    await auth.api.signInUsername({ body: { username: signInUsername(SLUG, "owner"), password: PASSWORD } });
    const before = (await prisma.session.findMany({ where: { userId: ids.owner }, select: { id: true } })).map((r) => r.id);
    assert.ok(before.length > 0);
    const { code } = await codeFor("owner");
    const { client, calls } = fakeEmailClient();
    assert.equal((await resetWithCode(SLUG, "owner", code!, "brand new password 1", { client })).ok, true);
    assert.equal(await prisma.session.count({ where: { id: { in: before } } }), 0, "every earlier session ended");
    assert.equal(await signsIn("owner", PASSWORD), false);
    assert.equal(await signsIn("owner", "brand new password 1"), true);
    assert.equal((await resetWithCode(SLUG, "owner", code!, "another password 1")).ok, false, "used once");
    assert.equal(calls.length, 1, "the owner is told their password changed");
    assert.match(calls[0].payload.subject, /password was changed/);
    assert.equal(calls[0].payload.to, "owner@reset.test");
  });

  it("counts wrong codes, and after five refuses even the right one", async () => {
    const { code } = await codeFor("owner");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < MAX_TRIES; i++) assert.equal((await resetWithCode(SLUG, "owner", wrong, "brand new password 2")).ok, false);
    assert.equal((await resetWithCode(SLUG, "owner", code!, "brand new password 2")).ok, false, "out of tries");
    assert.equal(await signsIn("owner", PASSWORD), true, "the password didn't change");
  });

  it("only takes the newest code, and not once it has run out", async () => {
    const first = await codeFor("owner");
    const second = await codeFor("owner");
    if (first.code !== second.code) assert.equal((await resetWithCode(SLUG, "owner", first.code!, "brand new password 3")).ok, false, "an older code");
    await prisma.ownerResetCode.updateMany({ where: { userId: ids.owner }, data: { createdAt: new Date(Date.now() - 20 * 60000), expiresAt: new Date(Date.now() - 60000) } });
    assert.equal((await resetWithCode(SLUG, "owner", second.code!, "brand new password 3")).ok, false, "expired");
    assert.equal(await signsIn("owner", PASSWORD), true);
  });

  it("is bound to the account: one owner's code doesn't reset another owner who has a live code too", async () => {
    const mine = await codeFor("owner");
    const theirs = await codeFor("owner", OTHER);
    assert.equal(theirs.outcome, "sent");
    if (mine.code !== theirs.code) assert.equal((await resetWithCode(OTHER, "owner", mine.code!, "brand new password 4")).ok, false);
    assert.equal(await signsIn("owner", PASSWORD, OTHER), true, "the other owner's password is unchanged");
    assert.equal((await resetWithCode(OTHER, "owner", theirs.code!, "brand new password 4")).ok, true, "their own code works");
  });

  it("refuses an owner who was disabled or made a manager after asking", async () => {
    const { code } = await codeFor("owner");
    await prisma.user.update({ where: { id: ids.owner }, data: { banned: true } });
    assert.equal((await resetWithCode(SLUG, "owner", code!, "brand new password 7")).ok, false);
    await prisma.user.update({ where: { id: ids.owner }, data: { banned: false } });
    await prisma.eventMember.update({ where: { eventId_userId: { eventId: event.id, userId: ids.owner } }, data: { role: EVENT_ROLE.MANAGER } });
    assert.equal((await resetWithCode(SLUG, "owner", code!, "brand new password 7")).ok, false);
    await prisma.eventMember.update({ where: { eventId_userId: { eventId: event.id, userId: ids.owner } }, data: { role: EVENT_ROLE.OWNER } });
  });

  it("can't be guessed past its tries by a burst of wrong codes at once", async () => {
    const { code } = await codeFor("owner");
    const wrong = code === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: 12 }, () => resetWithCode(SLUG, "owner", wrong, "brand new password 8")));
    const row = await prisma.ownerResetCode.findFirstOrThrow({ where: { userId: ids.owner } });
    assert.equal(row.attempts, MAX_TRIES);
    assert.equal((await resetWithCode(SLUG, "owner", code!, "brand new password 8")).ok, false, "the right one is refused now");
  });

  it("lets only one of two resets with the same right code through", async () => {
    const { code } = await codeFor("owner");
    const results = await Promise.all([resetWithCode(SLUG, "owner", code!, "brand new password 9"), resetWithCode(SLUG, "owner", code!, "brand new password 10")]);
    assert.equal(results.filter((r) => r.ok).length, 1);
  });

  it("sends no more than the hourly codes for a burst of requests at once", async () => {
    await Promise.all(Array.from({ length: 8 }, () => codeFor("owner")));
    assert.equal(await prisma.ownerResetCode.count({ where: { userId: ids.owner } }), CODES_PER_HOUR);
  });

  it(`stops working for the day after ${WRONG_TRIES_PER_DAY} wrong codes, whichever codes they were on`, async () => {
    for (let round = 0; round < 2; round++) {
      const { code } = await codeFor("owner");
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < MAX_TRIES; i++) await resetWithCode(SLUG, "owner", wrong, "brand new password 11");
    }
    const next = await codeFor("owner");
    assert.equal(next.outcome, "locked", "no more codes today");
    assert.equal(next.calls.length, 0);
    // Even a live code that is right is refused while the account is locked for the day.
    await prisma.ownerResetCode.create({ data: { userId: ids.owner, codeHash: codeHash(ids.owner, "424242"), expiresAt: new Date(Date.now() + 600000) } });
    assert.equal((await resetWithCode(SLUG, "owner", "424242", "brand new password 13")).ok, false);
    assert.equal(await signsIn("owner", PASSWORD), true);
  });

  it("takes back a code whose email couldn't be sent, so an earlier code still works", async () => {
    const first = await codeFor("owner");
    const { client } = fakeEmailClient(rejected(422, "validation_error"));
    assert.equal(await requestResetCode(SLUG, "owner", { client }), "send-failed");
    assert.equal(await prisma.ownerResetCode.count({ where: { userId: ids.owner } }), 1, "only the first code is kept");
    assert.equal((await resetWithCode(SLUG, "owner", first.code!, "brand new password 12")).ok, true);
  });

  describe("through the actions", () => {
    it("tells everyone the same thing when they ask for a code", async () => {
      for (const name of ["owner", "manager", "nobody"]) {
        assert.deepEqual(await asPerson(null, () => requestResetCodeAction(SLUG, name)), { ok: true, message: CODE_SENT }, name);
      }
      await flushAfter();
      assert.equal(await prisma.ownerResetCode.count({ where: { userId: ids.owner } }), 0, "no email key in tests, so the code was taken back");
      assert.deepEqual(await asPerson(null, () => requestResetCodeAction("test-reset-missing", "owner")), { ok: true, message: CODE_SENT });
      assert.equal((await asPerson(null, () => requestResetCodeAction(SLUG, ""))).ok, false);
      assert.equal((await asPerson(null, () => requestResetCodeAction("Not A Slug", "owner"))).ok, false);
    });

    it("refuses any code that can't be used with one message, and checks the code's and password's shape", async () => {
      assert.deepEqual(await asPerson(null, () => resetPasswordAction(SLUG, "owner", "123456", "brand new password 5")), { ok: false, message: CODE_REFUSED, field: "code" });
      assert.deepEqual(await asPerson(null, () => resetPasswordAction(SLUG, "nobody", "123456", "brand new password 5")), { ok: false, message: CODE_REFUSED, field: "code" });
      assert.equal((await asPerson(null, () => resetPasswordAction(SLUG, "owner", "12345", "brand new password 5"))).field, "code");
      assert.equal((await asPerson(null, () => resetPasswordAction(SLUG, "owner", "123456", "short"))).field, "password");
    });

    it("slow down one address that asks too often", async () => {
      const from = new Headers({ "x-forwarded-for": "203.0.113.9" });
      for (let i = 0; i < 10; i++) assert.equal((await asPerson(from, () => requestResetCodeAction(SLUG, "nobody"))).ok, true);
      const blocked = await asPerson(from, () => requestResetCodeAction(SLUG, "nobody"));
      assert.equal(blocked.ok, false);
      assert.match(blocked.message, /Too many tries/);
      assert.equal((await asPerson(new Headers({ "x-forwarded-for": "198.51.100.7" }), () => requestResetCodeAction(SLUG, "nobody"))).ok, true, "another address is fine");
      await flushAfter();
    });

    it("resets with the emailed code, then signs them in and sends them to their event", async () => {
      const { code } = await codeFor("owner");
      assert.equal(await sentTo(() => asPerson(null, () => resetPasswordAction(SLUG, "owner", code!, "brand new password 6"))), `/manage/${SLUG}`);
      assert.equal(await signsIn("owner", "brand new password 6"), true);
    });
  });
});
