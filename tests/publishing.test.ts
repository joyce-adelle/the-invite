import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson, sentTo } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { approvePublishAction, declinePublishAction } from "@/lib/actions/admin";
import { requestPublishAction, updateEventDesignAction, updateEventLookAction } from "@/lib/actions/event-settings";
import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { getEvent, listPublishRequests, requestPublish, setEventStatus, updateEventLook } from "@/lib/data/events";
import { requirePlatformAdmin } from "@/lib/session";
import type { Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Stage 5b: the owner's touches on their card, asking to publish, and the
// platform Admin approving or declining. Real signed-in people, real actions.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const SLUG = "test-publishing";
const OTHER = "test-publishing-other";
const PASSWORD = "publishing password 1";
const PLATFORM = { username: "tpb_platform", password: "platform password 1" };

async function signIn(username: string, password: string): Promise<Headers> {
  const { headers } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
  return new Headers({ cookie: headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });
}

describe("the card's look and asking to publish", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;
  let other: Event;
  const people = {} as Record<"owner" | "manager" | "door" | "stranger" | "platform", Headers>;
  const fresh = async () => (await getEvent(event.id))!;

  before(async () => {
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await upsertAdmin(prisma, PLATFORM);
    event = await createTestEvent(SLUG, { status: "DRAFT", name: "Publishing Party" });
    other = await createTestEvent(OTHER, { status: "DRAFT" });
    for (const [name, role] of [["owner", EVENT_ROLE.OWNER], ["manager", EVENT_ROLE.MANAGER], ["door", EVENT_ROLE.CHECK_IN]] as const) {
      await insertStaffAccount(prisma, event, { username: name, password: PASSWORD }, role);
      people[name] = await signIn(signInUsername(SLUG, name), PASSWORD);
    }
    await insertStaffAccount(prisma, other, { username: "owner", password: PASSWORD }, EVENT_ROLE.OWNER);
    people.stranger = await signIn(signInUsername(OTHER, "owner"), PASSWORD);
    people.platform = await signIn(PLATFORM.username, PLATFORM.password);
  });
  after(async () => {
    await deleteTestEvent(SLUG);
    await deleteTestEvent(OTHER);
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await prisma.$disconnect();
  });

  describe("the card's look", () => {
    const look = (who: Headers | null, input: unknown) => asPerson(who, () => updateEventLookAction(SLUG, input));

    it("saves nothing for a design that offers nothing (classic floral)", async () => {
      assert.equal((await look(people.owner, { cardLine1: "Hello", cardLine2: "Title", cardColourKey: "navy" })).ok, true);
      const saved = await fresh();
      assert.deepEqual([saved.cardLine1, saved.cardLine2, saved.cardColourKey], [null, null, null]);
    });

    it("saves the lines and a palette colour for Plain, tidied, and empty lines as their defaults", async () => {
      assert.equal((await asPerson(people.owner, () => updateEventDesignAction(SLUG, "plain"))).ok, true);
      assert.equal((await look(people.owner, { cardLine1: "  With   love ", cardLine2: "", cardColourKey: "navy" })).ok, true);
      const saved = await fresh();
      assert.deepEqual([saved.cardLine1, saved.cardLine2, saved.cardColourKey], ["With love", null, "navy"]);
    });

    it("refuses a colour that isn't in the palette, and a line that's too long", async () => {
      const bad = await look(people.owner, { cardLine1: "x".repeat(41), cardColourKey: "neon" });
      assert.ok(!bad.ok && bad.fieldErrors?.cardLine1 && bad.fieldErrors.cardColourKey);
      assert.equal((await fresh()).cardColourKey, "navy", "unchanged");
    });

    it("is the owner's alone: a manager, door account, stranger or signed-out visitor is sent away", async () => {
      assert.equal(await sentTo(() => look(people.manager, { cardColourKey: "burgundy" })), `/manage/${SLUG}`);
      assert.equal(await sentTo(() => look(people.door, { cardColourKey: "burgundy" })), `/check-in/event/${SLUG}`);
      assert.equal(await sentTo(() => look(people.stranger, { cardColourKey: "burgundy" })), "not-found");
      assert.equal(await sentTo(() => look(null, { cardColourKey: "burgundy" })), `/e/${SLUG}/login`);
      assert.equal((await fresh()).cardColourKey, "navy");
    });
  });

  describe("asking to publish", () => {
    const ask = (who: Headers | null, withdraw = false) => asPerson(who, () => requestPublishAction(SLUG, withdraw));

    it("lets only the owner ask", async () => {
      assert.equal(await sentTo(() => ask(people.manager)), `/manage/${SLUG}`);
      assert.equal(await sentTo(() => ask(people.stranger)), "not-found");
      assert.equal((await fresh()).publishRequestedAt, null);
      assert.equal((await ask(people.owner)).ok, true);
      assert.ok((await fresh()).publishRequestedAt);
      assert.deepEqual((await listPublishRequests()).filter((r) => r.slug === SLUG).map((r) => r.owners[0].username), ["owner"]);
    });

    it("lets the owner take it back, and ask again", async () => {
      assert.equal((await ask(people.owner, true)).ok, true);
      assert.equal((await fresh()).publishRequestedAt, null);
      assert.equal((await ask(people.owner, true)).ok, false, "nothing left to take back");
      assert.equal((await ask(people.owner)).ok, true);
    });
  });

  describe("the Admin's page", () => {
    it("is the platform Admin's alone: sign in when signed out, \"not found\" for anyone else", async () => {
      assert.equal(await sentTo(() => asPerson(null, () => requirePlatformAdmin())), "/login");
      for (const who of [people.owner, people.manager, people.door, people.stranger]) {
        assert.equal(await sentTo(() => asPerson(who, () => requirePlatformAdmin())), "not-found");
      }
      assert.equal(await sentTo(() => asPerson(people.platform, () => requirePlatformAdmin())), "nowhere: it ran");
    });
  });

  describe("the Admin's decision", () => {
    const seen = async () => (await fresh()).updatedAt.toISOString();
    const approve = async (who: Headers | null, id = event.id, at?: string) => asPerson(who, async () => approvePublishAction(id, at ?? (await seen())));
    const decline = async (who: Headers | null, note: string, at?: string) => asPerson(who, async () => declinePublishAction(event.id, at ?? (await seen()), note));

    it("can't be made by anyone but the platform Admin, the event's own owner included", async () => {
      for (const who of [people.owner, people.manager, people.door, people.stranger, null]) {
        assert.equal((await approve(who)).ok, false);
        assert.equal((await decline(who, "No")).ok, false);
      }
      assert.equal((await fresh()).status, "DRAFT");
      assert.ok((await fresh()).publishRequestedAt, "still waiting");
    });

    it("keeps the owner's place in the queue when they ask twice", async () => {
      const first = (await fresh()).publishRequestedAt!;
      assert.equal((await asPerson(people.owner, () => requestPublishAction(SLUG))).ok, true);
      assert.equal((await fresh()).publishRequestedAt!.getTime(), first.getTime());
    });

    it("applies to the event only as the Admin saw it: a change since, or a new request, makes them look again", async () => {
      const looked = await seen();
      // The owner edits the card while waiting.
      assert.equal((await asPerson(people.owner, () => updateEventLookAction(SLUG, { cardLine2: "Changed after the Admin looked" }))).ok, true);
      const stale = await approve(people.platform, event.id, looked);
      assert.equal(stale.ok, false);
      assert.match(stale.message, /changed since you looked/);
      assert.equal((await fresh()).status, "DRAFT", "nothing was published");
      const staleDecline = await decline(people.platform, "No", looked);
      assert.match(staleDecline.message, /changed since you looked/);
      assert.ok((await fresh()).publishRequestedAt, "still waiting");
    });

    it("doesn't apply to a request the owner took back and made again after the Admin looked", async () => {
      const looked = await seen();
      assert.equal((await asPerson(people.owner, () => requestPublishAction(SLUG, true))).ok, true);
      assert.equal((await asPerson(people.owner, () => requestPublishAction(SLUG))).ok, true);
      assert.match((await approve(people.platform, event.id, looked)).message, /changed since you looked/);
      assert.equal((await fresh()).status, "DRAFT");
    });

    it("declines with a note the owner sees, and the event stays a draft", async () => {
      assert.equal((await decline(people.platform, "  ")).ok, false, "a note is needed");
      assert.equal((await decline(people.platform, "x".repeat(501))).ok, false, "at most 500 characters");
      const result = await decline(people.platform, "Please add the venue.");
      assert.equal(result.ok, true);
      const saved = await fresh();
      assert.deepEqual([saved.status, saved.publishRequestedAt, saved.publishNote], ["DRAFT", null, "Please add the venue."]);
      const after = await approve(people.platform);
      assert.equal(after.ok, false, "nothing is waiting now");
      assert.match(after.message, /isn't waiting/);
    });

    it("approves a request the owner made again: the event goes live and the note is cleared", async () => {
      assert.equal((await asPerson(people.owner, () => requestPublishAction(SLUG))).ok, true);
      assert.equal((await fresh()).publishNote, null, "asking again clears the old note");
      assert.equal((await approve(people.platform)).ok, true);
      const saved = await fresh();
      assert.deepEqual([saved.status, saved.publishRequestedAt, saved.publishNote], ["PUBLISHED", null, null]);
      assert.equal((await asPerson(people.owner, () => requestPublishAction(SLUG))).ok, false, "already published");
    });

    it("never publishes another event, or one that didn't ask, or from a bad request", async () => {
      assert.equal((await approve(people.platform, other.id, (await getEvent(other.id))!.updatedAt.toISOString())).ok, false);
      assert.equal((await getEvent(other.id))!.status, "DRAFT");
      for (const bad of ["not-a-uuid", "", 7, null]) assert.equal((await asPerson(people.platform, () => approvePublishAction(bad, new Date().toISOString()))).ok, false);
      assert.equal((await asPerson(people.platform, () => approvePublishAction(other.id, "yesterday"))).ok, false);
    });
  });

  describe("status changes and ended events", () => {
    it("settles a waiting request when the event is published or ended another way", async () => {
      await prisma.event.update({ where: { id: other.id }, data: { publishRequestedAt: new Date() } });
      await setEventStatus(OTHER, "ARCHIVED");
      const ended = (await getEvent(other.id))!;
      assert.deepEqual([ended.status, ended.publishRequestedAt], ["ARCHIVED", null]);
      assert.equal(await requestPublish(other.id), false, "an ended event can't ask");
      assert.equal(await updateEventLook(other.id, { cardLine1: "x", cardLine2: null, cardColourKey: null }), null, "nor change its card");
      await setEventStatus(OTHER, "DRAFT");
    });
  });

  describe("what the card can print", () => {
    it("refuses words on the front that the card's lettering can't print, saying which", async () => {
      await prisma.event.update({ where: { id: other.id }, data: { designKey: "plain" } });
      const otherOwner = await signIn(signInUsername(OTHER, "owner"), PASSWORD);
      const result = await asPerson(otherOwner, () => updateEventLookAction(OTHER, { cardLine2: "🎉 Party 🎉", cardLine1: "Ọmọ́ Ẹ̀gbọ́n" }));
      assert.ok(!result.ok && result.fieldErrors?.cardLine2?.includes("🎉"), JSON.stringify(result));
      assert.equal(result.ok === false && result.fieldErrors?.cardLine1, undefined, "Yorùbá letters print fine");
      const invisible = await asPerson(otherOwner, () => updateEventLookAction(OTHER, { cardLine2: "Ada\u00ad\u200dTunde ❤\ufe0f" }));
      assert.ok(!invisible.ok);
      assert.equal(invisible.fieldErrors?.cardLine2, "The card can't print ❤. Please leave it out.", "only the heart: invisible characters and the emoji selector don't count");
      assert.equal((await getEvent(other.id))!.cardLine2, null, "nothing was saved");
    });
  });
});
