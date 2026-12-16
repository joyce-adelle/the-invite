import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson, sentTo } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { signUpAction } from "@/lib/actions/sign-up";
import { auth } from "@/lib/auth";
import { roleIn } from "@/lib/event-access";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { createInvite, findUsableInvite, resendInvite } from "@/lib/invites";
import { InviteGoneError, NEW_EVENT_DEFAULTS, signUpEventOwner } from "@/lib/sign-up";
import { staffUsername } from "@/lib/validation/account";
import { isEventSlug, nthSlug, slugFromName } from "@/lib/validation/event";
import { INVITE_GONE, signUpSchema } from "@/lib/validation/sign-up";
import { fakeEmailClient } from "./fake-email";
import { deleteTestEvent } from "./test-event";

// Signing up (stages 5a and 7b): a new event and its owner, made together, from
// an invite. Every account belongs to one event, so there is no account without one.

describe("an event's address, from its name", () => {
  it("is the name in lowercase words joined by hyphens, accents and apostrophes dropped", () => {
    assert.equal(slugFromName("Ada & Tunde's Wedding"), "ada-tundes-wedding");
    assert.equal(slugFromName("Ìyá Òpékè @ 80"), "iya-opeke-80");
    assert.equal(slugFromName("  Ọlá’s   50th!! "), "olas-50th");
    assert.equal(slugFromName("Straße Fest"), "strasse-fest");
    assert.equal(slugFromName("Ægir's Œuvre"), "aegirs-oeuvre");
    assert.equal(slugFromName("Işıl & Łukasz"), "isil-lukasz");
  });

  it("is always a valid address: never empty, reserved or too long, and cut at a word", () => {
    assert.equal(slugFromName("!!!"), "my-event");
    assert.equal(slugFromName("婚礼"), "my-event");
    assert.equal(slugFromName("Login"), "my-login");
    assert.equal(slugFromName("Event"), "my-event");
    assert.equal(slugFromName("New"), "my-new");
    const long = slugFromName("The Grand Celebration of the Eightieth Birthday of Our Beloved Mother and Grandmother");
    assert.ok(long.length <= 57 && !long.endsWith("-"), long);
    assert.ok(long.startsWith("the-grand-celebration"));
    for (const name of ["Ada & Tunde's Wedding", "!!!", "Login", "Event", "e", "Check-in", "x".repeat(200), "a-b", "--"]) {
      const slug = slugFromName(name);
      assert.ok(isEventSlug(slug), `${name} → ${slug}`);
      assert.ok(isEventSlug(nthSlug(slug, 99)), `${name} → ${nthSlug(slug, 99)}`);
    }
  });

  it("gets a number when the name's own is taken", () => {
    assert.equal(nthSlug("ada", 1), "ada");
    assert.equal(nthSlug("ada", 2), "ada-2");
  });
});

describe("what someone gives to sign up", () => {
  const parse = (input: Partial<Record<"eventName" | "username" | "password", string>>) =>
    signUpSchema.safeParse({ eventName: "Ada's Party", username: "ada", password: "a good password", ...input });

  it("tidies the name, and takes no email (that comes from the invite)", () => {
    const result = parse({ eventName: "  Ada\u202e's   Party " });
    assert.ok(result.success);
    assert.equal(result.data.eventName, "Ada 's Party");
    assert.ok(!("email" in result.data));
  });

  it("refuses an empty or unusable name, a bad username, and a short password", () => {
    for (const input of [{ eventName: "  " }, { eventName: "!!!" }, { username: "a b" }, { username: "x" }, { password: "short" }]) {
      assert.ok(!parse(input).success, JSON.stringify(input));
    }
  });
});

const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const PASSWORD = "owner password 1";
const NAME = "Test Signup Party";
const BASE = slugFromName(NAME);

/** A fresh invite for this email, its email caught by a stand-in client. */
async function invite(email = "owner@signup.test") {
  const { invite, url } = await createInvite(email, null, { client: fakeEmailClient().client });
  return { invite, token: new URL(url).searchParams.get("invite")! };
}

async function clean() {
  for (const { slug } of await prisma.event.findMany({ where: { slug: { startsWith: "test-signup" } }, select: { slug: true } })) {
    await deleteTestEvent(slug);
  }
  await prisma.organiserInvite.deleteMany({ where: { email: { endsWith: "@signup.test" } } });
}

describe("signing up", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  before(clean);
  after(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it("makes a draft event at an address from its name, with its owner, and uses up the invite", async () => {
    const { invite: inv } = await invite("ada@signup.test");
    const { event, ownerId } = await signUpEventOwner({ eventName: NAME, username: "Ada", password: PASSWORD }, inv);
    assert.equal(event.slug, BASE);
    assert.deepEqual([event.name, event.status, event.emailEnabled, event.timeZone], [NAME, "DRAFT", false, NEW_EVENT_DEFAULTS.timeZone]);
    assert.equal(await prisma.table.count({ where: { eventId: event.id } }), NEW_EVENT_DEFAULTS.maxTables);

    const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
    assert.equal(owner.username, staffUsername(BASE, "Ada"));
    assert.equal(owner.ownerEventId, event.id, "the account belongs to the event");
    assert.deepEqual([owner.contactEmail, owner.contactEmailVerified], ["ada@signup.test", true], "the invite's email, verified");
    assert.notEqual(owner.email, "ada@signup.test", "and isn't what they sign in with");
    assert.equal(owner.role, "user");
    assert.equal(await roleIn(owner, event.id), EVENT_ROLE.OWNER);

    const used = await prisma.organiserInvite.findUniqueOrThrow({ where: { id: inv.id } });
    assert.ok(used.usedAt);
    assert.equal(used.eventId, event.id);
  });

  it("refuses an invite used once already, making nothing", async () => {
    const { invite: inv } = await invite("twice@signup.test");
    await signUpEventOwner({ eventName: "Test Signup Twice", username: "ada", password: PASSWORD }, inv);
    const before = await prisma.event.count();
    await assert.rejects(signUpEventOwner({ eventName: "Test Signup Twice Again", username: "ada", password: PASSWORD }, inv), InviteGoneError);
    assert.equal(await prisma.event.count(), before, "the second event was undone");
  });

  it("lets only one of two sign-ups at the same moment use an invite", async () => {
    const { invite: inv } = await invite("race@signup.test");
    const results = await Promise.allSettled(
      ["Test Signup Same A", "Test Signup Same B"].map((eventName) => signUpEventOwner({ eventName, username: "ada", password: PASSWORD }, inv)),
    );
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected");
    assert.equal(won.length, 1);
    assert.ok(lost[0].reason instanceof InviteGoneError, "the other was refused because the invite was used");
    assert.equal(await prisma.event.count({ where: { slug: { in: ["test-signup-same-a", "test-signup-same-b"] } } }), 1);
    const winner = (won[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof signUpEventOwner>>>).value.event;
    assert.equal((await prisma.organiserInvite.findUniqueOrThrow({ where: { id: inv.id } })).eventId, winner.id);
  });

  it("refuses a link that was replaced by \"Send again\" or cancelled after it was opened", async () => {
    const opened = await invite("stale@signup.test");
    const found = (await findUsableInvite(opened.token))!;
    await resendInvite(found.id, { client: fakeEmailClient().client });
    await assert.rejects(signUpEventOwner({ eventName: "Test Signup Stale", username: "ada", password: PASSWORD }, found), InviteGoneError);

    const other = await invite("cancelled-late@signup.test");
    const otherFound = (await findUsableInvite(other.token))!;
    await prisma.organiserInvite.update({ where: { id: otherFound.id }, data: { cancelledAt: new Date() } });
    await assert.rejects(signUpEventOwner({ eventName: "Test Signup Late", username: "ada", password: PASSWORD }, otherFound), InviteGoneError);
    assert.equal(await prisma.event.count({ where: { slug: { in: ["test-signup-stale", "test-signup-late"] } } }), 0);
  });

  it("gives the next event with the same name a numbered address, each with its own account", async () => {
    const second = await signUpEventOwner({ eventName: NAME, username: "Ada", password: PASSWORD }, (await invite("ada@signup.test")).invite);
    assert.equal(second.event.slug, `${BASE}-2`);
    const first = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "Ada") } });
    assert.notEqual(first.id, second.ownerId, "two events, two separate accounts, the same email");
  });

  it("signs each owner in to their own event, by its address and their username", async () => {
    const first = await auth.api.signInUsername({ body: { username: staffUsername(BASE, "ada"), password: PASSWORD } });
    const second = await auth.api.signInUsername({ body: { username: staffUsername(`${BASE}-2`, "ada"), password: PASSWORD } });
    assert.notEqual(first.user.id, second.user.id, "two events' owners are two accounts");
    await assert.rejects(auth.api.signInUsername({ body: { username: staffUsername(`${BASE}-2`, "ada"), password: "wrong password 1" } }));
    await assert.rejects(auth.api.signInUsername({ body: { username: "ada", password: PASSWORD } }), "not without the event");
  });

  it("gives sign-ups with the same name at the same moment different addresses", async () => {
    const invites = await Promise.all(["r1", "r2", "r3", "r4"].map((who) => invite(`${who}@signup.test`)));
    const results = await Promise.all(invites.map(({ invite: inv }) => signUpEventOwner({ eventName: "Test Signup Race", username: "ada", password: PASSWORD }, inv)));
    assert.deepEqual(results.map((r) => r.event.slug).sort(), ["test-signup-race", "test-signup-race-2", "test-signup-race-3", "test-signup-race-4"]);
  });

  it("moves on to a random ending when the numbered addresses run out", async () => {
    const base = "test-signup-full";
    await prisma.event.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({ slug: nthSlug(base, i + 1), name: "x", timeZone: "UTC", maxTables: 1, seatsPerTable: 1 })),
    });
    const { event } = await signUpEventOwner({ eventName: "Test Signup Full", username: "ada", password: PASSWORD }, (await invite()).invite);
    assert.match(event.slug, /^test-signup-full-[a-z0-9]{4}$/);
    assert.ok(isEventSlug(event.slug));
  });

  describe("through the server action", () => {
    it("signs up from a link, returns the address, and signs them in", async () => {
      const { token } = await invite("chi@signup.test");
      const to = await sentTo(() => asPerson(null, () => signUpAction(token, { eventName: "Test Signup Action", username: "chi", password: PASSWORD })));
      assert.equal(to, "/manage/test-signup-action/setup?welcome=1", "on to the event's setup, with the welcome");
      const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername("test-signup-action", "chi") } });
      assert.equal(await prisma.session.count({ where: { userId: owner.id } }), 1, "signed in");
      assert.equal(await findUsableInvite(token), null, "the link is used up");
    });

    it("signs someone already signed in over to the new event's owner, and gives the old account nothing there", async () => {
      const old = await auth.api.signInUsername({ body: { username: staffUsername(BASE, "ada"), password: PASSWORD }, returnHeaders: true });
      const cookies = new Headers({ cookie: old.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });
      const { token } = await invite("again@signup.test");
      assert.equal(await sentTo(() => asPerson(cookies, () => signUpAction(token, { eventName: "Test Signup Again", username: "ada", password: PASSWORD }))), "/manage/test-signup-again/setup?welcome=1");
      const event = await prisma.event.findUniqueOrThrow({ where: { slug: "test-signup-again" } });
      const oldOwner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "ada") } });
      assert.equal(await roleIn(oldOwner, event.id), null, "the first event's owner is a stranger to the new one");
    });

    it("gives one answer to a used, cancelled, expired or made-up link, and makes nothing", async () => {
      const used = (await invite("used@signup.test")).token;
      await sentTo(() => asPerson(null, () => signUpAction(used, { eventName: "Test Signup Used", username: "ada", password: PASSWORD })));
      const cancelled = await invite("cancelled@signup.test");
      await prisma.organiserInvite.update({ where: { id: cancelled.invite.id }, data: { cancelledAt: new Date() } });
      const expired = await invite("expired@signup.test");
      await prisma.organiserInvite.update({ where: { id: expired.invite.id }, data: { sentAt: new Date(Date.now() - 20 * 86400000), expiresAt: new Date(Date.now() - 1000) } });
      const before = await prisma.event.count();
      for (const token of [used, cancelled.token, expired.token, "x".repeat(43), "", null, 7]) {
        const result = await asPerson(null, () => signUpAction(token, { eventName: "Test Signup Refused", username: "ada", password: PASSWORD }));
        assert.deepEqual(result, { ok: false, message: INVITE_GONE }, String(token));
      }
      assert.equal(await prisma.event.count(), before);
    });

    it("checks the details first, and ignores anything else sent", async () => {
      const { token } = await invite("sneaky@signup.test");
      const bad = await asPerson(null, () => signUpAction(token, { eventName: "", username: "a b", password: "x" }));
      assert.ok(!bad.ok && bad.fieldErrors?.eventName && bad.fieldErrors.username && bad.fieldErrors.password);
      assert.ok(await findUsableInvite(token), "a mistake doesn't use up the invite");
      const sneaky = await sentTo(() =>
        asPerson(null, () =>
          signUpAction(token, { eventName: "Test Signup Sneaky", username: "chi", password: PASSWORD, email: "other@else.test", slug: "iya-opeke-80", status: "PUBLISHED", role: "super_admin", emailEnabled: true }),
        ),
      );
      assert.equal(sneaky, "/manage/test-signup-sneaky/setup?welcome=1");
      const event = await prisma.event.findUniqueOrThrow({ where: { slug: "test-signup-sneaky" } });
      assert.deepEqual([event.status, event.emailEnabled], ["DRAFT", false]);
      const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername("test-signup-sneaky", "chi") } });
      assert.deepEqual([owner.role, owner.contactEmail], ["user", "sneaky@signup.test"], "the email is the invite's, not the one sent");
    });
  });

  it("keeps a contact email lowercase, verified only when there is one, and only on an account that belongs to an event", async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "ada") } });
    await assert.rejects(prisma.user.update({ where: { id: owner.id }, data: { contactEmail: "Ada@Example.test" } }), /users_contact_email_shape/);
    // A new address isn't verified, whatever changes it; and nothing is verified without an address.
    const changed = await prisma.user.update({ where: { id: owner.id }, data: { contactEmail: "new@signup.test" } });
    assert.equal(changed.contactEmailVerified, false);
    const cleared = await prisma.user.update({ where: { id: owner.id }, data: { contactEmail: null } });
    assert.equal(cleared.contactEmailVerified, false);
    await assert.rejects(prisma.user.update({ where: { id: owner.id }, data: { contactEmailVerified: true } }), /users_contact_email_verified_has_email/);
    await assert.rejects(
      prisma.user.create({ data: { id: "test-signup-loose", name: "x", email: "loose@example.test", contactEmail: "loose@example.test" } }),
      /users_contact_email_staff_only/,
    );
  });
});
