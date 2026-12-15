import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { checkInGuest, getCheckInView } from "@/lib/data/check-in";
import { isGuestError } from "@/lib/data/errors";
import { createEvent, getEventBySlug } from "@/lib/data/events";
import {
  approveGuest,
  cancelGuest,
  createGuest,
  createGuestRequest,
  getListedGuests,
  getDashboardCounts,
  getGuest,
  updateGuestDetails,
} from "@/lib/data/guests";
import { assignTable, deleteHost, renameHost } from "@/lib/data/host-management";
import { getHostName, getPublicHost, getPublicHosts } from "@/lib/data/hosts";
import { recordPhysicalArrivals, undoPhysicalArrival } from "@/lib/data/physical-check-in";
import { createSupportRequest, getSupportRequests, resolveSupportRequest } from "@/lib/data/support";
import { handleInvitationRequest } from "@/lib/invitation-request";
import { approveInvitation } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";
import type { Guest } from "@/types/guest";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Two events that look alike on purpose: the same host address, the same table
// numbers and a guest with the same name in each. Whatever one event's id is
// passed with, the other event's records must behave as if they didn't exist,
// and the database must refuse records that link the two.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const A_SLUG = "test-scope-a";
const B_SLUG = "test-scope-b";
const CREATED_SLUG = "test-scope-created";
const STAFF = "tscope-door";
const ok = async () => ({ id: "test-email-id" });

type Side = { event: string; host: string; guest: Guest };
let A: Side;
let B: Side;

async function makeSide(slug: string, hostId: string): Promise<Side> {
  const event = (await createTestEvent(slug)).id;
  await prisma.host.create({
    data: {
      id: hostId,
      eventId: event,
      slug: "same-host",
      name: "Same Family",
      capacity: 4,
      tables: { create: [{ number: 1, capacity: 2 }, { number: 2, capacity: 2, cardType: "PHYSICAL" }] },
    },
  });
  const pending = await createGuestRequest(event, { name: "Ada Lovelace", email: "ada@scope-test.invalid", invitedBy: hostId });
  const { guest } = await approveInvitation(event, pending.id, ok);
  return { event, host: hostId, guest };
}

const notFound = (promise: Promise<unknown>) =>
  assert.rejects(promise, (error) => isGuestError(error, "GUEST_NOT_FOUND"));

describe("keeping events apart", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  const removeFixtures = async () => {
    for (const slug of [A_SLUG, B_SLUG, CREATED_SLUG]) await deleteTestEvent(slug);
    await prisma.user.deleteMany({ where: { id: STAFF } });
  };

  before(async () => {
    await removeFixtures();
    await prisma.user.create({
      data: { id: STAFF, name: STAFF, email: `${STAFF}@scope-test.invalid`, username: STAFF, role: "user" },
    });
    A = await makeSide(A_SLUG, "test-scope-host-a");
    B = await makeSide(B_SLUG, "test-scope-host-b");
    // The door staff member works at both events, so may be recorded in either.
    await prisma.eventMember.createMany({
      data: [A.event, B.event].map((eventId) => ({ eventId, userId: STAFF, role: "CHECK_IN" as const })),
    });
  });
  after(async () => {
    await removeFixtures();
    await prisma.$disconnect();
  });

  describe("the database", () => {
    it("lets each event have the same table numbers, host address and guest name", () => {
      assert.equal(A.guest.tableNumber, 1);
      assert.equal(B.guest.tableNumber, 1);
      assert.equal(A.guest.normalizedName, B.guest.normalizedName);
    });

    it("refuses a guest seated at another event's table or invited by another event's host", async () => {
      const base = { email: "x@scope-test.invalid", status: "PENDING" as const };
      await assert.rejects(
        prisma.guest.create({
          data: { ...base, eventId: A.event, name: "Cross Host", normalizedName: "crosshost", invitedBy: B.host },
        }),
        /foreign key/i,
      );
      // Table 7 exists only in B, so a guest of A can't be seated there.
      await prisma.table.create({ data: { eventId: B.event, number: 7, capacity: 2, hostId: B.host } });
      await assert.rejects(
        prisma.guest.create({
          data: {
            ...base,
            eventId: A.event,
            name: "Cross Table",
            normalizedName: "crosstable",
            invitedBy: A.host,
            status: "APPROVED",
            tableNumber: 7,
          },
        }),
        /foreign key/i,
      );
    });

    it("refuses a table given to another event's host, and a door count at another event's table", async () => {
      await assert.rejects(
        prisma.table.update({ where: { eventId_number: { eventId: A.event, number: 1 } }, data: { hostId: B.host } }),
        /foreign key/i,
      );
      await assert.rejects(
        prisma.physicalArrival.create({ data: { eventId: A.event, tableNumber: 99, count: 1, recordedBy: STAFF } }),
        /foreign key/i,
      );
    });

    it("refuses a second guest with the same name in one event", async () => {
      await assert.rejects(
        prisma.guest.create({
          data: {
            eventId: A.event,
            name: "ADA LOVELACE",
            normalizedName: A.guest.normalizedName,
            email: "y@scope-test.invalid",
            invitedBy: A.host,
          },
        }),
        /unique/i,
      );
    });
  });

  describe("guests", () => {
    it("treats another event's guest as not found, and leaves it untouched", async () => {
      assert.equal(await getGuest(A.event, B.guest.id), null);
      await notFound(cancelGuest(A.event, B.guest.id));
      await notFound(approveGuest(A.event, B.guest.id));
      await notFound(updateGuestDetails(A.event, B.guest.id, { name: "Changed", email: "c@scope-test.invalid" }));
      const b = await getGuest(B.event, B.guest.id);
      assert.deepEqual([b?.status, b?.name], ["APPROVED", "Ada Lovelace"]);
    });

    it("can't move a guest to, or add one for, another event's host", async () => {
      const pending = await createGuest(A.event, { name: "Zzscope Mover", email: "m@scope-test.invalid", invitedBy: A.host });
      await assert.rejects(
        updateGuestDetails(A.event, pending.id, { name: pending.name, email: pending.email, invitedBy: B.host }),
        (error) => isGuestError(error, "UNKNOWN_HOST"),
      );
      await assert.rejects(
        createGuest(A.event, { name: "Zzscope Stray", email: "s@scope-test.invalid", invitedBy: B.host }),
        (error) => isGuestError(error, "UNKNOWN_HOST"),
      );
      await prisma.guest.delete({ where: { id: pending.id } });
    });

    it("checks a public request's name for duplicates within its event only", async () => {
      await assert.rejects(
        createGuestRequest(A.event, { name: "ada lovelace", email: "z@scope-test.invalid", invitedBy: A.host }),
        (error) => isGuestError(error, "DUPLICATE_NAME"),
      );
    });

    it("lists and counts each event's guests only", async () => {
      const page = await getListedGuests(A.event, {}, { page: 1, pageSize: 50 });
      assert.deepEqual(page.guests.map((g) => g.id), [A.guest.id]);
      const counts = await getDashboardCounts(A.event);
      assert.equal(counts.total, 1);
      assert.deepEqual(counts.hosts.map((h) => h.hostId), [A.host]);
    });
  });

  describe("hosts and tables", () => {
    it("finds a host address in its own event only", async () => {
      assert.deepEqual(await getPublicHosts(A.event), [{ slug: "same-host", name: "Same Family" }]);
      assert.ok(await getPublicHost(A.event, "same-host"));
      assert.equal(await getHostName(A.event, B.host), null);
    });

    it("saves a public request in the event the server chose, whatever the form says", async () => {
      const form = new FormData();
      form.set("name", "Zzscope Public");
      form.set("email", "p@scope-test.invalid");
      form.set("hostSlug", "same-host");
      form.set("eventId", B.event); // ignored: only the event at the address counts
      const outcome = await handleInvitationRequest(A_SLUG, form);
      assert.deepEqual(outcome, { goto: { eventSlug: A_SLUG, hostSlug: "same-host", page: "received" } });
      const saved = await prisma.guest.findFirstOrThrow({ where: { name: "Zzscope Public" } });
      assert.deepEqual([saved.eventId, saved.invitedBy], [A.event, A.host]);
      await prisma.guest.delete({ where: { id: saved.id } });
    });

    it("won't rename, delete or give a table to another event's host", async () => {
      await assert.rejects(renameHost(A.event, B.host, "Stolen Family"), /could not be found/);
      await assert.rejects(deleteHost(A.event, B.host), /could not be found/);
      await assert.rejects(assignTable(A.event, 1, B.host), /could not be found/);
      assert.equal(await getHostName(B.event, B.host), "Same Family");
    });
  });

  describe("at the door", () => {
    it("doesn't know another event's QR code, and can't check its guest in", async () => {
      assert.equal(await getCheckInView(A.event, B.guest.checkInToken!), null);
      assert.deepEqual(await checkInGuest(A.event, B.guest.checkInToken!, STAFF), { outcome: "not-found" });
      assert.equal((await getGuest(B.event, B.guest.id))?.checkedInAt, null);
    });

    it("counts printed cards at its own table, and can't undo another event's count", async () => {
      const recorded = await recordPhysicalArrivals(B.event, B.host, 2, 1, STAFF);
      assert.equal(recorded.outcome, "recorded");
      const entry = await prisma.physicalArrival.findFirstOrThrow({ where: { eventId: B.event } });
      assert.deepEqual(await undoPhysicalArrival(A.event, entry.id, STAFF), { outcome: "not-found" });
      assert.equal((await prisma.physicalArrival.findUniqueOrThrow({ where: { id: entry.id } })).undoneAt, null);
    });
  });

  describe("help requests", () => {
    it("lists and resolves each event's requests only", async () => {
      const request = await createSupportRequest(B.event, {
        name: "Bo",
        email: "bo@scope-test.invalid",
        issueType: "OTHER",
        message: "help",
      });
      assert.deepEqual(await getSupportRequests(A.event), []);
      assert.equal(await resolveSupportRequest(A.event, request.id), null);
      assert.equal((await getSupportRequests(B.event))[0].status, "OPEN");
    });
  });

  describe("creating an event", () => {
    it("makes a draft with its tables 1 to n, unassigned and digital", async () => {
      const event = await createEvent({
        slug: CREATED_SLUG,
        name: "  Created Party ",
        timeZone: "Europe/London",
        maxTables: 3,
        seatsPerTable: 4,
      });
      assert.deepEqual([event.status, event.name, event.emailEnabled], ["DRAFT", "Created Party", false]);
      const tables = await prisma.table.findMany({ where: { eventId: event.id }, orderBy: { number: "asc" } });
      assert.deepEqual(
        tables.map((t) => [t.number, t.capacity, t.hostId, t.cardType]),
        [1, 2, 3].map((n) => [n, 4, null, "DIGITAL"]),
      );
      assert.equal((await getEventBySlug(CREATED_SLUG))?.id, event.id);
    });

    it("refuses a taken address, a malformed one, an unknown time zone and silly numbers", async () => {
      const valid = { slug: "test-scope-new", name: "New", timeZone: "Africa/Lagos", maxTables: 1, seatsPerTable: 1 };
      await assert.rejects(createEvent({ ...valid, slug: A_SLUG }), /already an event/);
      for (const slug of ["Upper", "two--hyphens", "-edge", "spa ce", "x".repeat(61)]) {
        await assert.rejects(createEvent({ ...valid, slug }), /address/);
      }
      await assert.rejects(createEvent({ ...valid, timeZone: "Mars/Olympus" }), /time zone/);
      await assert.rejects(createEvent({ ...valid, maxTables: 0 }), /tables/);
      await assert.rejects(createEvent({ ...valid, seatsPerTable: 51 }), /Seats/);
      await assert.rejects(createEvent({ ...valid, name: "  " }), /name/);
      assert.equal(await getEventBySlug("test-scope-new"), null);
    });
  });
});
