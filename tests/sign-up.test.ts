import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { mayOrganiserSignUp, ORGANISER_TEST_EMAILS, organiserSignUpOpen } from "@/config/organisers";
import { signUpAction } from "@/lib/actions/sign-up";
import { auth } from "@/lib/auth";
import { roleIn } from "@/lib/event-access";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { CantSignUpError, NEW_EVENT_DEFAULTS, SIGN_UPS_PER_HOUR, signUpEventOwner, TooManySignUpsError } from "@/lib/sign-up";
import { staffUsername } from "@/lib/validation/account";
import { isEventSlug, nthSlug, slugFromName } from "@/lib/validation/event";
import { CANT_SIGN_UP, signUpSchema } from "@/lib/validation/sign-up";
import { deleteTestEvent } from "./test-event";

// Signing up (stage 5a): a new event and its owner, made together. Every account
// belongs to one event, so there is no account without one.

// Sign-up is only open locally; these tests are local. Extra addresses come from the server's own list.
Object.assign(process.env, {
  NODE_ENV: process.env.NODE_ENV ?? "test",
  ORGANISER_SIGNUP_EMAILS: "race1@example.test, race2@example.test,race3@example.test,race4@example.test, limit@example.test",
});

describe("who may sign up during the beta", () => {
  const [listed] = ORGANISER_TEST_EMAILS;

  it("is the hard-coded list, compared without case", () => {
    assert.equal(mayOrganiserSignUp(listed, { NODE_ENV: "development" }), true);
    assert.equal(mayOrganiserSignUp(`  ${listed.toUpperCase()} `, { NODE_ENV: "development" }), true);
    assert.equal(mayOrganiserSignUp("someone@else.test", { NODE_ENV: "development" }), false);
    assert.equal(mayOrganiserSignUp("", { NODE_ENV: "development" }), false);
  });

  it("is open only when running locally, or when switched on: an unknown or missing environment keeps it closed", () => {
    assert.equal(organiserSignUpOpen({ NODE_ENV: "development" }), true);
    assert.equal(organiserSignUpOpen({ NODE_ENV: "test" }), true);
    for (const NODE_ENV of [undefined, "", "staging", "production", "Development"]) {
      assert.equal(organiserSignUpOpen({ NODE_ENV }), false, String(NODE_ENV));
    }
    assert.equal(organiserSignUpOpen({ NODE_ENV: "staging", ALLOW_TEST_ORGANISER_SIGNUP: "true" }), true);
  });

  it("adds the server's own addresses, so real testers' emails never go in the public code", () => {
    const env = { NODE_ENV: "development", ORGANISER_SIGNUP_EMAILS: " Real.Tester@Mail.example , ,other@mail.example" };
    assert.equal(mayOrganiserSignUp("real.tester@mail.example", env), true);
    assert.equal(mayOrganiserSignUp("OTHER@mail.example", env), true);
    assert.equal(mayOrganiserSignUp("", env), false, "an empty entry lets nobody in");
    assert.equal(mayOrganiserSignUp("real.tester@mail.example", { NODE_ENV: "development" }), false);
    for (const email of ORGANISER_TEST_EMAILS) assert.match(email, /@example\.test$/, "the committed list is made-up addresses only");
  });

  it("is closed in production unless it is switched on, since nothing verifies the address", () => {
    assert.equal(organiserSignUpOpen({ NODE_ENV: "production" }), false);
    assert.equal(mayOrganiserSignUp(listed, { NODE_ENV: "production" }), false);
    for (const value of ["1", "yes", "TRUE", ""]) assert.equal(organiserSignUpOpen({ NODE_ENV: "production", ALLOW_TEST_ORGANISER_SIGNUP: value }), false, value);
    assert.equal(mayOrganiserSignUp(listed, { NODE_ENV: "production", ALLOW_TEST_ORGANISER_SIGNUP: "true" }), true);
  });
});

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
  const parse = (input: Partial<Record<"eventName" | "username" | "email" | "password", string>>) =>
    signUpSchema.safeParse({ eventName: "Ada's Party", username: "ada", email: "ada@example.test", password: "a good password", ...input });

  it("tidies the name and lowercases the email", () => {
    const result = parse({ eventName: "  Ada‮'s   Party ", email: " Ada@Example.TEST " });
    assert.ok(result.success);
    assert.equal(result.data.eventName, "Ada 's Party");
    assert.equal(result.data.email, "ada@example.test");
  });

  it("refuses an empty or unusable name, a bad username or email, and a short password", () => {
    for (const input of [{ eventName: "  " }, { eventName: "!!!" }, { username: "a b" }, { username: "x" }, { email: "nope" }, { password: "short" }]) {
      assert.ok(!parse(input).success, JSON.stringify(input));
    }
  });
});

const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const [LISTED, LISTED_2] = ORGANISER_TEST_EMAILS;
const PASSWORD = "owner password 1";
const NAME = "Test Signup Party";
const BASE = slugFromName(NAME);

async function clean() {
  for (const { slug } of await prisma.event.findMany({ where: { slug: { startsWith: "test-signup" } }, select: { slug: true } })) {
    await deleteTestEvent(slug);
  }
}

describe("signing up", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  before(clean);
  after(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it("makes a draft event at an address from its name, with its owner, in one go", async () => {
    const { event, ownerId } = await signUpEventOwner({ eventName: NAME, username: "Ada", email: LISTED, password: PASSWORD });
    assert.equal(event.slug, BASE);
    assert.deepEqual([event.name, event.status, event.emailEnabled, event.timeZone], [NAME, "DRAFT", false, NEW_EVENT_DEFAULTS.timeZone]);
    assert.equal(await prisma.table.count({ where: { eventId: event.id } }), NEW_EVENT_DEFAULTS.maxTables);

    const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
    assert.equal(owner.username, staffUsername(BASE, "Ada"));
    assert.equal(owner.ownerEventId, event.id, "the account belongs to the event");
    assert.equal(owner.contactEmail, LISTED, "the real address is kept to reach them");
    assert.notEqual(owner.email, LISTED, "and isn't what they sign in with");
    assert.equal(owner.role, "user");
    assert.equal(await roleIn(owner, event.id), EVENT_ROLE.OWNER);
  });

  it("gives the next event with the same name a numbered address, and lets the same email own it too", async () => {
    const second = await signUpEventOwner({ eventName: NAME, username: "Ada", email: LISTED, password: PASSWORD });
    assert.equal(second.event.slug, `${BASE}-2`);
    const third = await signUpEventOwner({ eventName: NAME, username: "Bola", email: LISTED_2, password: PASSWORD });
    assert.equal(third.event.slug, `${BASE}-3`);
    const first = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "Ada") } });
    assert.notEqual(first.id, second.ownerId, "two events, two separate accounts");
  });

  it("makes nothing for an email that isn't on the list", async () => {
    const before = await prisma.event.count();
    await assert.rejects(signUpEventOwner({ eventName: "Test Signup Nope", username: "ada", email: "someone@else.test", password: PASSWORD }), CantSignUpError);
    assert.equal(await prisma.event.count(), before);
  });

  it("signs each owner in to their own event, by its address and their username", async () => {
    const first = await auth.api.signInUsername({ body: { username: staffUsername(BASE, "ada"), password: PASSWORD } });
    const second = await auth.api.signInUsername({ body: { username: staffUsername(`${BASE}-2`, "ada"), password: PASSWORD } });
    assert.notEqual(first.user.id, second.user.id, "two events' owners are two accounts");
    await assert.rejects(auth.api.signInUsername({ body: { username: staffUsername(`${BASE}-2`, "ada"), password: "wrong password 1" } }));
    await assert.rejects(auth.api.signInUsername({ body: { username: "ada", password: PASSWORD } }), "not without the event");
  });

  it("gives sign-ups with the same name at the same moment different addresses", async () => {
    const results = await Promise.all(
      ["race1", "race2", "race3", "race4"].map((who) =>
        signUpEventOwner({ eventName: "Test Signup Race", username: "ada", email: `${who}@example.test`, password: PASSWORD }),
      ),
    );
    assert.deepEqual(results.map((r) => r.event.slug).sort(), ["test-signup-race", "test-signup-race-2", "test-signup-race-3", "test-signup-race-4"]);
  });

  it("moves on to a random ending when the numbered addresses run out", async () => {
    const base = "test-signup-full";
    await prisma.event.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({ slug: nthSlug(base, i + 1), name: "x", timeZone: "UTC", maxTables: 1, seatsPerTable: 1 })),
    });
    const { event } = await signUpEventOwner({ eventName: "Test Signup Full", username: "ada", email: LISTED_2, password: PASSWORD });
    assert.match(event.slug, /^test-signup-full-[a-z0-9]{4}$/);
    assert.ok(isEventSlug(event.slug));
  });

  it(`allows ${SIGN_UPS_PER_HOUR} sign-ups an hour per email, so a script can't fill the database`, async () => {
    for (let i = 1; i <= SIGN_UPS_PER_HOUR; i++) {
      await signUpEventOwner({ eventName: `Test Signup Limit ${i}`, username: "ada", email: "limit@example.test", password: PASSWORD });
    }
    const before = await prisma.event.count();
    await assert.rejects(
      signUpEventOwner({ eventName: "Test Signup Limit Over", username: "ada", email: "limit@example.test", password: PASSWORD }),
      TooManySignUpsError,
    );
    assert.equal(await prisma.event.count(), before);
  });

  describe("through the server action", () => {
    it("signs up, returns the address, and signs them in", async () => {
      const result = await asPerson(null, () => signUpAction({ eventName: "Test Signup Action", username: "chi", email: LISTED, password: PASSWORD }));
      assert.deepEqual(result, { ok: true, slug: "test-signup-action", eventName: "Test Signup Action", signedIn: true });
      const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername("test-signup-action", "chi") } });
      assert.equal(await prisma.session.count({ where: { userId: owner.id } }), 1, "signed in");
    });

    it("signs someone already signed in over to the new event's owner, and gives the old account nothing there", async () => {
      const old = await auth.api.signInUsername({ body: { username: staffUsername(BASE, "ada"), password: PASSWORD }, returnHeaders: true });
      const cookies = new Headers({ cookie: old.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });
      const result = await asPerson(cookies, () =>
        signUpAction({ eventName: "Test Signup Again", username: "ada", email: LISTED_2, password: PASSWORD }),
      );
      assert.ok(result.ok && result.signedIn);
      const event = await prisma.event.findUniqueOrThrow({ where: { slug: "test-signup-again" } });
      const oldOwner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "ada") } });
      assert.equal(await roleIn(oldOwner, event.id), null, "the first event's owner is a stranger to the new one");
      const newOwner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername("test-signup-again", "ada") } });
      assert.equal(await prisma.session.count({ where: { userId: newOwner.id } }), 1);
    });

    it("gives one answer to an email that may not sign up, and makes nothing", async () => {
      const before = await prisma.event.count();
      const result = await asPerson(null, () => signUpAction({ eventName: "Test Signup Refused", username: "chi", email: "someone@else.test", password: PASSWORD }));
      assert.deepEqual(result, { ok: false, message: CANT_SIGN_UP });
      assert.equal(await prisma.event.count(), before);
    });

    it("checks the details first, and ignores anything else sent", async () => {
      const bad = await asPerson(null, () => signUpAction({ eventName: "", username: "a b", email: LISTED, password: "x" }));
      assert.ok(!bad.ok && bad.fieldErrors?.eventName && bad.fieldErrors.username && bad.fieldErrors.password);
      const sneaky = await asPerson(null, () =>
        signUpAction({ eventName: "Test Signup Sneaky", username: "chi", email: LISTED, password: PASSWORD, slug: "iya-opeke-80", status: "PUBLISHED", role: "super_admin", emailEnabled: true }),
      );
      assert.ok(sneaky.ok);
      const event = await prisma.event.findUniqueOrThrow({ where: { slug: "test-signup-sneaky" } });
      assert.deepEqual([event.status, event.emailEnabled], ["DRAFT", false]);
      const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername("test-signup-sneaky", "chi") } });
      assert.equal(owner.role, "user");
    });
  });

  it("keeps a contact email lowercase, and only on an account that belongs to an event", async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { username: staffUsername(BASE, "ada") } });
    await assert.rejects(prisma.user.update({ where: { id: owner.id }, data: { contactEmail: "Ada@Example.test" } }), /users_contact_email_shape/);
    await assert.rejects(prisma.user.update({ where: { id: owner.id }, data: { contactEmail: "no-at-sign" } }), /users_contact_email_shape/);
    await assert.rejects(
      prisma.user.create({ data: { id: "test-signup-loose", name: "x", email: "loose@example.test", contactEmail: "loose@example.test" } }),
      /users_contact_email_staff_only/,
    );
  });
});
