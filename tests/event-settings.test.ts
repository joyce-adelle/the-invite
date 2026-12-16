import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";

import { getEvent, updateEventDetails } from "@/lib/data/events";
import { prisma } from "@/lib/prisma";
import {
  EVENT_COLOUR_MAX,
  EVENT_NAME_MAX,
  EVENT_VENUE_MAX,
  eventDetailsSchema,
} from "@/lib/validation/event";
import { createTestEvent, deleteTestEvent } from "./test-event";
import type { Event } from "@/lib/generated/prisma/client";

// An event's own details: what an owner may type, and that saving them changes
// those four fields and nothing else. Local database only.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const SLUG = "test-settings";

const parse = (input: Record<string, string>) =>
  eventDetailsSchema.safeParse({ name: "Ada's party", timeZone: "Africa/Lagos", venue: "", colourOfTheDay: "", ...input });

describe("what an owner may enter for their event", () => {
  it("keeps a plain name, venue and colour, tidied to single spaces", () => {
    const result = parse({ name: "  Ada's   Party ", venue: "The Hall,\n  Ibadan", colourOfTheDay: " White  and gold " });
    assert.ok(result.success);
    assert.deepEqual(result.data, {
      name: "Ada's Party",
      timeZone: "Africa/Lagos",
      venue: "The Hall, Ibadan",
      colourOfTheDay: "White and gold",
    });
  });

  it("turns an empty venue or colour into null, which leaves it off the card", () => {
    const result = parse({ venue: "   ", colourOfTheDay: "" });
    assert.ok(result.success);
    assert.equal(result.data.venue, null);
    assert.equal(result.data.colourOfTheDay, null);
  });

  it("needs a name, and refuses one that is too long, and says which field", () => {
    for (const name of ["", "   "]) {
      const result = parse({ name });
      assert.ok(!result.success);
      assert.deepEqual(result.error.issues.map((i) => i.path[0]), ["name"]);
    }
    assert.ok(parse({ name: "x".repeat(EVENT_NAME_MAX) }).success);
    assert.ok(!parse({ name: "x".repeat(EVENT_NAME_MAX + 1) }).success);
    assert.ok(parse({ venue: "x".repeat(EVENT_VENUE_MAX) }).success);
    assert.ok(!parse({ venue: "x".repeat(EVENT_VENUE_MAX + 1) }).success);
    assert.ok(parse({ colourOfTheDay: "x".repeat(EVENT_COLOUR_MAX) }).success);
    assert.ok(!parse({ colourOfTheDay: "x".repeat(EVENT_COLOUR_MAX + 1) }).success);
  });

  it("only accepts a real time zone", () => {
    for (const timeZone of ["Africa/Lagos", "Europe/London", "UTC"]) assert.ok(parse({ timeZone }).success, timeZone);
    for (const timeZone of ["", "Lagos", "Mars/Olympus", "../etc", "+01:00", "EST", "africa/lagos", "Etc/GMT+1x"])
      assert.ok(!parse({ timeZone }).success, timeZone);
  });

  it("strips control and direction-override characters, and ignores anything else sent", () => {
    const result = eventDetailsSchema.safeParse({
      name: "Ada‮'s\u0000 party",
      timeZone: "Africa/Lagos",
      venue: "",
      colourOfTheDay: "",
      slug: "someone-elses",
      status: "ARCHIVED",
      emailEnabled: true,
    });
    assert.ok(result.success);
    assert.equal(result.data.name, "Ada 's party");
    assert.deepEqual(Object.keys(result.data).sort(), ["colourOfTheDay", "name", "timeZone", "venue"]);
  });
});

describe("saving an event's details", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;

  before(async () => {
    event = await createTestEvent(SLUG, { status: "PUBLISHED", emailEnabled: false, maxTables: 7, seatsPerTable: 3 });
  });
  after(async () => {
    await deleteTestEvent(SLUG);
    await prisma.$disconnect();
  });

  it("starts with no venue or colour", () => {
    assert.equal(event.venue, null);
    assert.equal(event.colourOfTheDay, null);
  });

  it("changes the name, time zone, venue and colour, and nothing else about the event", async () => {
    const saved = await updateEventDetails(event.id, {
      name: "Renamed",
      timeZone: "Europe/London",
      venue: "The Hall, Ibadan",
      colourOfTheDay: "White",
    });
    assert.ok(saved);
    assert.deepEqual(
      { name: saved.name, timeZone: saved.timeZone, venue: saved.venue, colour: saved.colourOfTheDay },
      { name: "Renamed", timeZone: "Europe/London", venue: "The Hall, Ibadan", colour: "White" },
    );
    assert.deepEqual(
      {
        slug: saved.slug,
        status: saved.status,
        emailEnabled: saved.emailEnabled,
        maxTables: saved.maxTables,
        seatsPerTable: saved.seatsPerTable,
        createdAt: saved.createdAt,
      },
      {
        slug: event.slug,
        status: event.status,
        emailEnabled: event.emailEnabled,
        maxTables: event.maxTables,
        seatsPerTable: event.seatsPerTable,
        createdAt: event.createdAt,
      },
      "address, status, email switch, tables, seats and creation date are untouched",
    );
  });

  it("clears the venue and colour when they're emptied", async () => {
    const saved = await updateEventDetails(event.id, { name: "Renamed", timeZone: "Africa/Lagos", venue: null, colourOfTheDay: null });
    assert.equal(saved?.venue, null);
    assert.equal(saved?.colourOfTheDay, null);
  });

  it("gives null for an event that doesn't exist", async () => {
    assert.equal(
      await updateEventDetails("00000000-0000-4000-8000-0000000000ff", { name: "x", timeZone: "UTC", venue: null, colourOfTheDay: null }),
      null,
    );
  });

  it("doesn't change an event that has ended, even if it ended after the caller's check", async () => {
    await prisma.event.update({ where: { id: event.id }, data: { status: "ARCHIVED" } });
    try {
      const before = await getEvent(event.id);
      const saved = await updateEventDetails(event.id, { name: "Too late", timeZone: "UTC", venue: null, colourOfTheDay: null });
      assert.equal(saved, null);
      assert.equal((await getEvent(event.id))?.name, before?.name);
    } finally {
      await prisma.event.update({ where: { id: event.id }, data: { status: "PUBLISHED" } });
    }
  });

  it("is refused by the database when the text is too long or empty, so no path around the form works", async () => {
    await assert.rejects(prisma.event.update({ where: { id: event.id }, data: { venue: "x".repeat(121) } }), /events_venue_length/);
    await assert.rejects(prisma.event.update({ where: { id: event.id }, data: { venue: "" } }), /events_venue_length/);
    await assert.rejects(
      prisma.event.update({ where: { id: event.id }, data: { colourOfTheDay: "x".repeat(61) } }),
      /events_colour_of_the_day_length/,
    );
    assert.equal((await getEvent(event.id))?.venue, null, "nothing was saved");
  });
});

// Server actions and route handlers are public endpoints and need a real
// session to run, so these guard their structure: who is asked, and in what order.
const read = (file: string) => readFileSync(file, "utf8");

describe("who may choose an event's card design", () => {
  const action = read("lib/actions/event-settings.ts");
  const design = action.slice(action.indexOf("export async function updateEventDesignAction"));

  it("asks for an owner of the event, and that it can be changed, before looking at the key sent", () => {
    assert.match(design, /requireEventWrite\(typeof slug === "string" \? slug : "", EVENT_ROLE\.OWNER\)/);
    assert.ok(design.indexOf("requireEventWrite(") < design.indexOf("isDesignKey("), "access first, then the key");
    assert.doesNotMatch(design, /EVENT_ROLE\.MANAGER|CHECK_IN/);
  });

  it("saves only a design from the library, for the verified event", () => {
    assert.match(design, /const \{ event \} = checked\.access;/);
    assert.match(design, /updateEventDesign\(event\.id, designKey\)/);
    assert.ok(design.indexOf("isDesignKey(") < design.indexOf("updateEventDesign("), "checked against the library first");
    const data = read("lib/data/events.ts");
    const update = data.slice(data.indexOf("export async function updateEventDesign"));
    assert.deepEqual([...update.slice(update.indexOf("data: {")).matchAll(/data: \{ (\w+) \}/g)].map((m) => m[1]), ["designKey"]);
  });

  it("lets the sample card show only a design from the library", () => {
    const route = read("app/manage/[slug]/settings/sample-card/route.ts");
    assert.match(route, /!isDesignKey\(wanted\)/);
    assert.ok(route.indexOf("getEventAccess(") < route.indexOf("isDesignKey("), "access before the key");
  });
});

describe("who may change an event's details", () => {
  const action = read("lib/actions/event-settings.ts");

  it("asks for an owner of the event, and that it can be changed, before reading anything sent", () => {
    assert.match(action, /requireEventWrite\(typeof slug === "string" \? slug : "", EVENT_ROLE\.OWNER\)/);
    assert.ok(action.indexOf("requireEventWrite(") < action.indexOf("eventDetailsSchema.safeParse("), "access first, then the input");
    assert.doesNotMatch(action, /EVENT_ROLE\.MANAGER|CHECK_IN/, "no weaker role is accepted");
  });

  it("takes the event from the verified access, never from what the browser sent", () => {
    assert.match(action, /const \{ event \} = checked\.access;/);
    assert.match(action, /updateEventDetails\(event\.id, parsed\.data\)/);
    assert.doesNotMatch(action, /input\.(slug|id|status|emailEnabled|maxTables|seatsPerTable)/);
  });

  it("saves only what the schema lets through, so a forged address, status or email switch is dropped", () => {
    const schema = read("lib/validation/event.ts");
    const body = schema.slice(schema.indexOf("export const eventDetailsSchema"), schema.indexOf("export type EventDetails"));
    assert.deepEqual([...body.matchAll(/^\s{2}(\w+)[:,]/gm)].map((m) => m[1]), ["name", "timeZone", "venue", "colourOfTheDay"]);
    const data = read("lib/data/events.ts");
    const start = data.indexOf("export async function updateEventDetails");
    const update = data.slice(start, data.indexOf("\n}\n", start));
    assert.deepEqual(
      [...update.slice(update.indexOf("data: {")).matchAll(/^\s{6}(\w+):/gm)].map((m) => m[1]),
      ["name", "timeZone", "venue", "colourOfTheDay"],
    );
  });

  it("shows the settings page and sample card to owners only", () => {
    assert.match(read("components/app/manage/event-settings.tsx"), /requireEventRole\(slug, EVENT_ROLE\.OWNER\)/);
    const route = read("app/manage/[slug]/settings/sample-card/route.ts");
    assert.match(route, /getEventAccess\(slug, EVENT_ROLE\.OWNER\)/);
    assert.ok(route.indexOf("getEventAccess(") < route.indexOf("createAccessCardPdf("), "access first, then the card");
    assert.match(read("components/app/manage/manage-frame.tsx"), /role === EVENT_ROLE\.OWNER && \(\s*<Link\s+href=\{routes\.manageSettings\(slug\)\}/);
  });

  it("makes the sample card from no real guest and a code that opens nobody", () => {
    const route = read("app/manage/[slug]/settings/sample-card/route.ts");
    assert.doesNotMatch(route, /getGuest|prisma|checkInToken|ensureCheckInToken/);
    assert.match(route, /SAMPLE-NOT-A-REAL-CODE/);
  });
});
