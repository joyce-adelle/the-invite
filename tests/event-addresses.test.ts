import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it, mock } from "node:test";

import { submitSupportRequest } from "@/lib/actions/support";
import {
  createEvent,
  getEventBySlug,
  getEventOfCheckInToken,
  getPublicEvent,
  listEventsFor,
  setEventStatus,
} from "@/lib/data/events";
import { createGuest, getGuest } from "@/lib/data/guests";
import { isGuestError } from "@/lib/data/errors";
import { doorOpen, eventAllowsWrites, eventNotEditableReason } from "@/lib/event-access";
import { parseStatus } from "@/lib/event-status";
import { handleInvitationRequest } from "@/lib/invitation-request";
import { approveInvitation, moveInvitationTable, resendAccessCard } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { isEventSlug, isReservedEventSlug, RESERVED_EVENT_SLUGS } from "@/lib/validation/event";
import { fakeEmailClient } from "./fake-email";
import { createTestEvent, deleteTestEvent } from "./test-event";
import type { Guest } from "@/types/guest";

// What makes an event reachable and changeable, against a real database: its
// address and status, who the public and the door can reach, and whether cards
// are emailed. Local database only.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const SLUGS = {
  live: "test-addr-live",
  draft: "test-addr-draft",
  ended: "test-addr-ended",
  noEmail: "test-addr-noemail",
} as const;
const STAFF = "taddr-door";
const ALL = [...Object.values(SLUGS), "test-addr-new", "test-addr-status"];

type Side = { id: string; hostId: string };
const sides = {} as Record<keyof typeof SLUGS, Side>;

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function makeSide(slug: string, settings: Parameters<typeof createTestEvent>[1]): Promise<Side> {
  const event = await createTestEvent(slug, settings);
  const hostId = `${slug}-host`;
  await prisma.host.create({
    data: {
      id: hostId,
      eventId: event.id,
      slug: "family",
      name: "Address Family",
      capacity: 4,
      tables: { create: [{ number: 1, capacity: 2 }, { number: 2, capacity: 2 }] },
    },
  });
  return { id: event.id, hostId };
}

const ok = async () => ({ id: "test-email-id" });
const sent = () => {
  const calls: Guest[] = [];
  return {
    calls,
    send: async (guest: Guest) => {
      calls.push(guest);
      return { id: "test-email-id" };
    },
  };
};
let counter = 0;
const pending = (side: Side) =>
  createGuest(side.id, { name: `Zzaddr Guest ${++counter}`, email: `g${counter}@addr-test.invalid`, invitedBy: side.hostId });

describe("event addresses and status", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  const removeFixtures = async () => {
    for (const slug of ALL) await deleteTestEvent(slug);
    await prisma.user.deleteMany({ where: { id: STAFF } });
  };

  before(async () => {
    await removeFixtures();
    sides.live = await makeSide(SLUGS.live, { status: "PUBLISHED", emailEnabled: true });
    sides.draft = await makeSide(SLUGS.draft, { status: "DRAFT" });
    sides.ended = await makeSide(SLUGS.ended, { status: "ARCHIVED" });
    sides.noEmail = await makeSide(SLUGS.noEmail, { status: "PUBLISHED", emailEnabled: false });
    await prisma.user.create({
      data: { id: STAFF, name: STAFF, email: `${STAFF}@addr-test.invalid`, username: STAFF, role: "user" },
    });
  });
  after(async () => {
    await removeFixtures();
    await prisma.$disconnect();
  });

  describe("addresses", () => {
    it("only allows well-formed addresses that the app's own pages don't use", () => {
      for (const good of ["iya-opeke-80", "a", "ada-40", "x".repeat(60)]) assert.equal(isEventSlug(good), true, good);
      for (const bad of ["", "Upper", "two--hyphens", "-edge", "edge-", "has space", "x".repeat(61), "a/b", "a:b", 42, null]) {
        assert.equal(isEventSlug(bad), false, String(bad));
      }
      for (const reserved of RESERVED_EVENT_SLUGS) {
        assert.equal(isEventSlug(reserved), false, reserved);
        assert.equal(isReservedEventSlug(reserved), true);
      }
    });

    it("keeps every reserved address out of the database too", async () => {
      for (const slug of RESERVED_EVENT_SLUGS) {
        await assert.rejects(
          prisma.event.create({ data: { slug, name: "Nope", timeZone: "UTC", maxTables: 1, seatsPerTable: 1 } }),
          /events_slug_not_reserved/,
          slug,
        );
      }
      await assert.rejects(createEvent({ slug: "login", name: "Nope", timeZone: "UTC", maxTables: 1, seatsPerTable: 1 }), /own pages/);
    });

    it("keeps old links working without a redirect ever standing in front of a live page", async () => {
      const { default: config } = await import("../next.config");
      const redirects = await config.redirects!();
      assert.ok(redirects.length >= 9);
      // Redirects are checked before any page, so none may start where a live page does...
      const LIVE = ["/e/", "/manage/", "/check-in/event/", "/login"];
      for (const { source, destination } of redirects) {
        assert.ok(!LIVE.some((live) => source.startsWith(live)), `${source} would hide a live page`);
        // ...and each leads to one.
        assert.ok(LIVE.some((live) => destination.startsWith(live)), `${source} goes to ${destination}, which isn't a live page`);
        assert.notEqual(source, "/admin", "/admin is the platform Admin's own page");
      }
      const to = (path: string) => redirects.find((r) => r.source === path)?.destination;
      assert.equal(to("/admin/login"), "/login");
      assert.equal(to("/admin/:slug/:path*"), "/manage/:slug/:path*", "an event's old /admin address becomes /manage");
      // The specific event #1 links come before that catch-all, which would read "hosts" as an event.
      const order = redirects.map((r) => r.source);
      assert.ok(order.indexOf("/admin/hosts/:path*") < order.indexOf("/admin/:slug/:path*"));
      assert.ok(order.indexOf("/admin/login") < order.indexOf("/admin/:slug/:path*"));
    });

    it("builds every address from the event's, so no page writes one by hand", () => {
      assert.equal(routes.event("ada"), "/e/ada");
      assert.equal(routes.invite("ada", "family"), "/e/ada/invite/family");
      assert.equal(routes.invite("ada", "family", "received"), "/e/ada/invite/family/received");
      assert.equal(routes.manage("ada"), "/manage/ada");
      assert.equal(routes.manageHost("ada", "a b"), "/manage/ada/hosts/a%20b");
      assert.equal(routes.manageGuestCard("ada", "g1"), "/manage/ada/guests/g1/access-card");
      assert.equal(routes.checkIn("ada"), "/check-in/event/ada");
      assert.equal(routes.checkInPrinted("ada"), "/check-in/event/ada/printed");
      assert.equal(routes.login(), "/login");
      assert.equal(routes.login({ event: "ada" }), "/e/ada/login", "an event's own sign-in page");
      assert.equal(routes.login({ event: "ada", next: "/check-in/x" }), "/e/ada/login?next=%2Fcheck-in%2Fx");
      assert.equal(routes.login({ next: "/check-in/x" }), "/login?next=%2Fcheck-in%2Fx");
      assert.equal(routes.login({ event: "a/../b" }), "/e/a%2F..%2Fb/login", "an odd address can't change the path");
    });
  });

  describe("what the public can reach", () => {
    it("finds a live or ended event by its address, and never a draft or a missing one", async () => {
      assert.equal((await getPublicEvent(SLUGS.live))?.id, sides.live.id);
      assert.equal((await getPublicEvent(SLUGS.ended))?.status, "ARCHIVED", "an ended event says so");
      assert.equal(await getPublicEvent(SLUGS.draft), null);
      assert.equal(await getPublicEvent("test-addr-nothing"), null);
      assert.equal((await getEventBySlug(SLUGS.draft))?.id, sides.draft.id, "staff still find the draft");
    });

    it("takes an invitation request only for a live event, whatever the form says", async () => {
      // The public form's names are letters only, so each request gets its own letters.
      const letters = (n: number) => String.fromCharCode(97 + (n % 26)) + String.fromCharCode(97 + (Math.floor(n / 26) % 26));
      const request = (slug: unknown, host = "family") =>
        handleInvitationRequest(slug, form({ name: `Zzaddr Public ${letters(++counter)}`, email: "p@addr-test.invalid", hostSlug: host }));

      assert.deepEqual(await request(SLUGS.live), { goto: { eventSlug: SLUGS.live, hostSlug: "family", page: "received" } });
      assert.equal(await prisma.guest.count({ where: { eventId: sides.live.id, name: { startsWith: "Zzaddr Public" } } }), 1);

      for (const closed of [SLUGS.draft, SLUGS.ended, "test-addr-nothing", "hosts", "", undefined, 42, ["a"]]) {
        const outcome = await request(closed);
        assert.ok("state" in outcome && /isn't taking/.test(outcome.state.message ?? ""), String(closed));
      }
      for (const id of [sides.draft.id, sides.ended.id]) {
        assert.equal(await prisma.guest.count({ where: { eventId: id } }), 0, "nothing saved in a draft or an ended event");
      }
    });

    it("finds the host only inside the event named, even with another event's host address", async () => {
      // "family" exists in every test event; a host that exists only in another event is unknown here.
      await prisma.host.update({ where: { id: sides.noEmail.hostId }, data: { slug: "only-here" } });
      const outcome = await handleInvitationRequest(
        SLUGS.live,
        form({ name: "Zzaddr Wrong Host", email: "w@addr-test.invalid", hostSlug: "only-here" }),
      );
      assert.ok("state" in outcome && /couldn't find that invitation/.test(outcome.state.message ?? ""));
      assert.equal(await prisma.guest.count({ where: { name: "Zzaddr Wrong Host" } }), 0);
    });

    it("takes help messages only for a live event, and saves them in that event", async () => {
      mock.method(console, "error", () => {});
      const message = (slug: string) =>
        submitSupportRequest(
          { status: "idle" },
          form({ name: "Bo", email: `bo-${slug}@addr-test.invalid`, issueType: "OTHER", message: "hello", eventSlug: slug }),
        );
      assert.deepEqual(await message(SLUGS.live), { status: "success" });
      for (const closed of [SLUGS.draft, SLUGS.ended, "test-addr-nothing"]) {
        const result = await message(closed);
        assert.ok(result.status === "error" && /isn't taking messages/.test(result.message ?? ""), closed);
      }
      assert.equal(await prisma.invitationSupportRequest.count({ where: { eventId: sides.live.id, name: "Bo" } }), 1);
      assert.equal(await prisma.invitationSupportRequest.count({ where: { eventId: { in: [sides.draft.id, sides.ended.id] } } }), 0);
      mock.restoreAll();
    });
  });

  describe("status", () => {
    it("can change while being set up (a draft) or live, never once ended, and never by a disabled account", () => {
      const user = { role: "user" as const };
      const platform = { role: "super_admin" as const };
      assert.equal(eventAllowsWrites({ status: "PUBLISHED" }, user), true);
      assert.equal(eventAllowsWrites({ status: "DRAFT" }, user), true, "its owner sets up a draft");
      assert.equal(eventAllowsWrites({ status: "DRAFT" }, platform), true);
      assert.equal(eventAllowsWrites({ status: "ARCHIVED" }, user), false);
      assert.equal(eventAllowsWrites({ status: "ARCHIVED" }, platform), false, "an ended event is read-only for everyone");
      assert.equal(eventAllowsWrites({ status: "DRAFT" }, { role: "super_admin", banned: true }), false);
      assert.equal(eventAllowsWrites({ status: "PUBLISHED" }, { role: "user", banned: true }), false);
    });

    it("opens the door only for a live event: a draft has no door yet, an ended one is closed", () => {
      const door = { role: "user" as const };
      assert.equal(doorOpen({ status: "PUBLISHED" }, door), true);
      assert.equal(doorOpen({ status: "DRAFT" }, door), false);
      assert.equal(doorOpen({ status: "ARCHIVED" }, door), false);
      assert.equal(doorOpen({ status: "PUBLISHED" }, { role: "user", banned: true }), false);
      for (const file of ["lib/actions/check-in.ts", "lib/actions/physical-check-in.ts"]) {
        const source = readFileSync(file, "utf8");
        assert.match(source, /!doorOpen\(access\.event, access\.user\)/, `${file} asks whether the door is open`);
        assert.doesNotMatch(source, /eventAllowsWrites/, `${file} uses nothing weaker`);
      }
    });

    it("says WHY a change is refused: an ended event has ended, a draft isn't open yet", () => {
      assert.match(eventNotEditableReason({ status: "ARCHIVED" }), /has ended/);
      const draft = eventNotEditableReason({ status: "DRAFT" });
      assert.match(draft, /isn't open yet.*published/);
      assert.doesNotMatch(draft, /ended/, "a draft owner is never told the event has ended");
    });

    it("is read from what a person types, and from nothing else", () => {
      for (const word of ["published", "Published", " PUBLISHED "]) assert.equal(parseStatus(word), "PUBLISHED");
      assert.equal(parseStatus("archived"), "ARCHIVED");
      assert.equal(parseStatus("draft"), "DRAFT");
      for (const nope of ["", "live", "ended", undefined, 3]) assert.equal(parseStatus(nope), null);
    });

    it("publishes, ends and reopens an event at once, and says when there is none", async () => {
      const event = await createEvent({ slug: "test-addr-status", name: "Status Party", timeZone: "UTC", maxTables: 1, seatsPerTable: 1 });
      assert.equal(event.status, "DRAFT");
      assert.equal(await getPublicEvent("test-addr-status"), null);
      assert.equal((await setEventStatus("test-addr-status", "PUBLISHED"))?.status, "PUBLISHED");
      assert.equal((await getPublicEvent("test-addr-status"))?.status, "PUBLISHED");
      assert.equal((await setEventStatus("test-addr-status", "ARCHIVED"))?.status, "ARCHIVED");
      assert.equal((await setEventStatus("test-addr-status", "PUBLISHED"))?.status, "PUBLISHED", "an ended event can be reopened");
      assert.equal(await setEventStatus("test-addr-nothing", "PUBLISHED"), null);
      await assert.rejects(setEventStatus("test-addr-status", "LIVE" as never), /isn't an event status/);
    });
  });

  describe("a QR code and the event it belongs to", () => {
    it("is found from the code alone, and a code that isn't a guest's belongs to nobody", async () => {
      const guest = await approveInvitation(sides.live.id, (await pending(sides.live)).id, ok);
      const other = await approveInvitation(sides.noEmail.id, (await pending(sides.noEmail)).id, ok);
      const token = guest.guest.checkInToken!;
      assert.equal((await getEventOfCheckInToken(token))?.id, sides.live.id);
      assert.equal((await getEventOfCheckInToken(other.guest.checkInToken ?? "none"))?.id ?? null, other.guest.checkInToken ? sides.noEmail.id : null);
      for (const nobody of ["", "short", "A".repeat(24), "not a token!!!!!!!!!!!!!!", token + "x"]) {
        assert.equal(await getEventOfCheckInToken(nobody), null, nobody);
      }
    });
  });

  describe("which events a person can open", () => {
    it("lists a member's events with their role, a platform super admin's every event, and a disabled account's none", async () => {
      await prisma.eventMember.createMany({
        data: [
          { eventId: sides.live.id, userId: STAFF, role: EVENT_ROLE.MANAGER },
          { eventId: sides.ended.id, userId: STAFF, role: EVENT_ROLE.CHECK_IN },
        ],
      });
      const mine = await listEventsFor({ id: STAFF, role: "user" });
      assert.deepEqual(
        mine.map((e) => [e.slug, e.role, e.status]).sort(),
        [
          [SLUGS.ended, EVENT_ROLE.CHECK_IN, "ARCHIVED"],
          [SLUGS.live, EVENT_ROLE.MANAGER, "PUBLISHED"],
        ],
      );
      assert.deepEqual(await listEventsFor({ id: STAFF, role: "user", banned: true }), []);

      const all = await listEventsFor({ id: "someone-else", role: "super_admin" });
      for (const slug of Object.values(SLUGS)) {
        assert.equal(all.find((e) => e.slug === slug)?.role, EVENT_ROLE.OWNER, slug);
      }
      assert.deepEqual(await listEventsFor({ id: "a-stranger", role: "user" }), []);
    });
  });

  describe("emailing cards", () => {
    it("emails an approved guest's card in an event that emails cards", async () => {
      const mailer = sent();
      const result = await approveInvitation(sides.live.id, (await pending(sides.live)).id, mailer.send);
      assert.deepEqual(result.delivery, { status: "SENT" });
      assert.equal(mailer.calls.length, 1);
    });

    it("sends nothing at all when the event doesn't email cards: not on approval, not on a table move", async () => {
      const mailer = sent();
      const approved = await approveInvitation(sides.noEmail.id, (await pending(sides.noEmail)).id, mailer.send);
      assert.deepEqual(approved.delivery, { status: "NOT_EMAILED", reason: "EMAIL_OFF" });
      assert.equal(approved.guest.status, "APPROVED", "still approved and seated");
      assert.ok(approved.guest.tableNumber);
      assert.equal(approved.guest.cardStatus, "NOT_SENT", "the card status is left alone");
      assert.ok(approved.guest.checkInToken, "and it still has the code its downloaded card carries");

      const table = approved.guest.tableNumber === 1 ? 2 : 1;
      const moved = await moveInvitationTable(sides.noEmail.id, approved.guest.id, table, mailer.send);
      assert.deepEqual(moved.delivery, { status: "NOT_EMAILED", reason: "EMAIL_OFF" });
      assert.equal(mailer.calls.length, 0, "nothing was sent");
    });

    it("refuses a manual send too, with a reason, and leaves the guest as they were", async () => {
      const mailer = sent();
      const { guest } = await approveInvitation(sides.noEmail.id, (await pending(sides.noEmail)).id, mailer.send);
      await assert.rejects(resendAccessCard(sides.noEmail.id, guest.id, mailer.send), (error) => {
        assert.ok(isGuestError(error, "EMAIL_OFF"));
        assert.match(error.message, /doesn't email access cards.*Download/);
        return true;
      });
      assert.equal(mailer.calls.length, 0);
      assert.equal((await getGuest(sides.noEmail.id, guest.id))?.cardStatus, "NOT_SENT");
    });

    it("turns off by event: one event's setting never reaches another's guests", async () => {
      const mailer = sent();
      await approveInvitation(sides.noEmail.id, (await pending(sides.noEmail)).id, mailer.send);
      await approveInvitation(sides.live.id, (await pending(sides.live)).id, mailer.send);
      assert.equal(mailer.calls.length, 1);
      assert.equal(mailer.calls[0].eventId, sides.live.id);
    });
  });
});

void fakeEmailClient;
