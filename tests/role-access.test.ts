import "./no-email"; // first: nothing here may send real email
import "dotenv/config";
import { asPerson, sentTo } from "./as-person"; // before anything that reads the request

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { GET as downloadCards } from "@/app/manage/[slug]/cards/route";
import { GET as sampleCard } from "@/app/manage/[slug]/settings/sample-card/route";
import { upsertAdmin } from "@/lib/admin-account";
import { updateEventDesignAction, updateEventDetailsAction } from "@/lib/actions/event-settings";
import { DEFAULT_DESIGN_KEY } from "@/config/designs";
import { auth } from "@/lib/auth";
import { eventNotEditableReason } from "@/lib/event-access";
import { approveGuest, createGuest } from "@/lib/data/guests";
import { getEvent } from "@/lib/data/events";
import type { Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { signInUsername } from "@/lib/validation/account";
import { createTestEvent, deleteTestEvent } from "./test-event";

// Who may use the owner and manager endpoints, tried for real: each person signs
// in, and the app's own route handlers and server actions run as them. Covers an
// owner, a manager, a door account, a stranger (the owner of another event), a
// signed-out visitor and the platform Admin, on live, draft and ended events.
// Local database only. Run with `npm test` (a single file needs
// `tsx --conditions=react-server --test`).
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const SLUGS = { live: "test-access-live", other: "test-access-other", draft: "test-access-draft", ended: "test-access-ended" } as const;
const PASSWORD = "password for the role tests";
const PLATFORM = { username: "tca_platform", password: "platform password 1" };

type Who = "owner" | "manager" | "door" | "stranger" | "platform" | "signedOut";
const people: Record<Who, Headers | null> = { owner: null, manager: null, door: null, stranger: null, platform: null, signedOut: null };
let events: Record<keyof typeof SLUGS, Event>;
const staff: Partial<Record<keyof typeof SLUGS, Record<"owner" | "manager" | "door", Headers>>> = {};

async function signIn(username: string, password: string): Promise<Headers> {
  const { headers } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
  return new Headers({ cookie: headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });
}

const slugRequest = (slug: string) => ({ params: Promise.resolve({ slug }) });
const call = <T>(who: Headers | null, fn: () => Promise<T>) => asPerson(who, fn);

const details = (name: string) => ({ name, timeZone: "Africa/Lagos", venue: "The Hall", colourOfTheDay: "Blue" });

describe("who may use the owner and manager endpoints", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  before(async () => {
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await upsertAdmin(prisma, PLATFORM);
    events = {
      live: await createTestEvent(SLUGS.live, { status: "PUBLISHED", maxTables: 6, seatsPerTable: 2 }),
      other: await createTestEvent(SLUGS.other, { status: "PUBLISHED", maxTables: 6, seatsPerTable: 2 }),
      draft: await createTestEvent(SLUGS.draft, { status: "DRAFT", maxTables: 6, seatsPerTable: 2 }),
      ended: await createTestEvent(SLUGS.ended, { status: "ARCHIVED", maxTables: 6, seatsPerTable: 2 }),
    };
    const roles = { owner: EVENT_ROLE.OWNER, manager: EVENT_ROLE.MANAGER, door: EVENT_ROLE.CHECK_IN } as const;
    for (const key of Object.keys(SLUGS) as (keyof typeof SLUGS)[]) {
      const slug = SLUGS[key];
      const accounts = {} as Record<"owner" | "manager" | "door", Headers>;
      for (const name of ["owner", "manager", "door"] as const) {
        await insertStaffAccount(prisma, events[key], { username: name, password: PASSWORD }, roles[name]);
        accounts[name] = await signIn(signInUsername(slug, name), PASSWORD);
      }
      staff[key] = accounts;
    }
    // A guest with a card in the live event, and one in the other, to see nothing leaks between them.
    for (const [event, host] of [[events.live, "test-access-host-live"], [events.other, "test-access-host-other"]] as const) {
      await prisma.host.create({
        data: { id: host, eventId: event.id, slug: host, name: "Family", capacity: 4, tables: { create: [{ number: 1, capacity: 2 }, { number: 2, capacity: 2 }] } },
      });
    }
    await approveGuest(events.live.id, (await createGuest(events.live.id, { name: "Live Guest", email: "live@access-test.invalid", invitedBy: "test-access-host-live" })).id);
    await approveGuest(events.other.id, (await createGuest(events.other.id, { name: "Other Guest", email: "other@access-test.invalid", invitedBy: "test-access-host-other" })).id);
    await prisma.host.create({
      data: { id: "test-access-host-ended", eventId: events.ended.id, slug: "test-access-host-ended", name: "Family", capacity: 2, tables: { create: [{ number: 1, capacity: 2 }] } },
    });
    await approveGuest(events.ended.id, (await createGuest(events.ended.id, { name: "Ended Guest", email: "ended@access-test.invalid", invitedBy: "test-access-host-ended" })).id);
    people.platform = await signIn(PLATFORM.username, PLATFORM.password);
  });
  after(async () => {
    for (const slug of Object.values(SLUGS)) await deleteTestEvent(slug);
    await prisma.user.deleteMany({ where: { username: PLATFORM.username } });
    await prisma.$disconnect();
  });

  /** The person, as they act in the event called `key`. A stranger is the owner of the other event. */
  const as = (who: Who, key: keyof typeof SLUGS): Headers | null => {
    if (who === "signedOut") return null;
    if (who === "platform") return people.platform;
    if (who === "stranger") return staff[key === "other" ? "live" : "other"]!.owner;
    return staff[key]![who];
  };

  describe("the sample card (owners only)", () => {
    const get = (who: Who, key: keyof typeof SLUGS, query = "") =>
      call(as(who, key), () => sampleCard(new Request(`http://localhost/manage/${SLUGS[key]}/settings/sample-card${query}`), slugRequest(SLUGS[key])));

    it("goes to an owner and the platform Admin, on a live, draft or ended event", async () => {
      for (const who of ["owner", "platform"] as const) {
        for (const key of ["live", "draft", "ended"] as const) {
          const response = await get(who, key);
          assert.equal(response.status, 200, `${who} on ${key}`);
          assert.equal(response.headers.get("content-type"), "application/pdf");
        }
      }
    });

    it("is refused to a manager, a door account, a stranger and a signed-out visitor, all the same way", async () => {
      const refusals = [];
      for (const key of ["live", "draft", "ended"] as const) {
        for (const who of ["manager", "door", "stranger", "signedOut"] as const) {
          const response = await get(who, key);
          assert.equal(response.status, 401, `${who} on ${key}`);
          refusals.push(await response.text());
        }
      }
      assert.equal(new Set(refusals).size, 1, "no refusal says more than another");
      assert.equal((await call(as("owner", "live"), () => sampleCard(new Request("http://localhost/x"), slugRequest("test-access-missing")))).status, 401, "a missing event looks the same");
    });

    it("shows another design only when it is in the library", async () => {
      assert.equal((await get("owner", "live", "?design=plain")).status, 200);
      for (const bad of ["?design=nope", "?design=", "?design=../../etc/passwd"]) assert.equal((await get("owner", "live", bad)).status, 404, bad);
      assert.equal((await get("manager", "live", "?design=plain")).status, 401, "access is decided before the design");
    });
  });

  describe("every card in one ZIP (managers and owners)", () => {
    const get = (who: Who, key: keyof typeof SLUGS, query = "") =>
      call(as(who, key), () => downloadCards(new Request(`http://localhost/manage/${SLUGS[key]}/cards${query}`), slugRequest(SLUGS[key])));

    it("goes to an owner, a manager and the platform Admin, and holds only this event's guests", async () => {
      for (const who of ["owner", "manager", "platform"] as const) {
        const response = await get(who, "live");
        assert.equal(response.status, 200, who);
        assert.equal(response.headers.get("content-type"), "application/zip");
        // The names of the files in the ZIP, whether or not their contents are compressed.
        const listing = Buffer.from(await response.arrayBuffer()).toString("latin1");
        const names = [...new Set([...listing.matchAll(/Table \d+ - ([^\x00]+?)\.pdf/g)].map((m) => m[1]))];
        assert.deepEqual(names, ["Live Guest"], `${who}: only the event's own guest`);
      }
    });

    it("is refused to a door account, a stranger and a signed-out visitor", async () => {
      for (const key of ["live", "draft", "ended"] as const) {
        for (const who of ["door", "stranger", "signedOut"] as const) assert.equal((await get(who, key)).status, 401, `${who} on ${key}`);
      }
    });

    it("treats a host of another event like one that doesn't exist, and leaks no guests", async () => {
      assert.equal((await get("manager", "live", "?host=test-access-host-other")).status, 404);
      assert.equal((await get("manager", "live", "?host=test-access-host-live")).status, 200);
    });

    it("is a read, so an ended event still hands them over, to its own managers only", async () => {
      assert.equal((await get("manager", "ended")).status, 200);
      assert.equal((await get("owner", "ended")).status, 200);
      assert.equal((await get("stranger", "ended")).status, 401);
    });
  });

  describe("changing the event's details and design (owners only, and only while it can change)", () => {
    const details$ = (who: Who, key: keyof typeof SLUGS, name: string) => call(as(who, key), () => updateEventDetailsAction(SLUGS[key], details(name)));
    const design$ = (who: Who, key: keyof typeof SLUGS, designKey: unknown) => call(as(who, key), () => updateEventDesignAction(SLUGS[key], designKey));
    const nameOf = async (key: keyof typeof SLUGS) => (await getEvent(events[key].id))!.name;
    const designOf = async (key: keyof typeof SLUGS) => (await getEvent(events[key].id))!.designKey;

    it("lets an owner save, and the platform Admin too, and changes only that event", async () => {
      const otherName = await nameOf("other");
      assert.deepEqual(await details$("owner", "live", "Renamed by owner"), { ok: true, message: "Your event's details were saved." });
      assert.equal(await nameOf("live"), "Renamed by owner");
      assert.equal((await details$("platform", "live", "Renamed by Admin")).ok, true);
      assert.equal(await nameOf("live"), "Renamed by Admin");
      assert.equal(await nameOf("other"), otherName, "another event is untouched");
    });

    it("sends a manager, a door account, a stranger and a signed-out visitor away, on any event, without changing anything", async () => {
      for (const key of ["live", "draft", "ended"] as const) {
        const [name, design] = [await nameOf(key), await designOf(key)];
        const slug = SLUGS[key];
        for (const act of [(who: Who) => details$(who, key, "Hacked"), (who: Who) => design$(who, key, "plain")]) {
          assert.equal(await sentTo(() => act("manager")), `/manage/${slug}`, `manager on ${key}`);
          assert.equal(await sentTo(() => act("door")), `/check-in/event/${slug}`, `door on ${key}`);
          assert.equal(await sentTo(() => act("stranger")), "not-found", `stranger on ${key}`);
          assert.match(await sentTo(() => act("signedOut")), new RegExp(`^/login\\?event=${slug}`), `signed out on ${key}`);
        }
        assert.deepEqual([await nameOf(key), await designOf(key)], [name, design], `${key} is unchanged`);
      }
    });

    it("lets an owner choose a design, and nothing else about the event changes", async () => {
      const before = { ...(await getEvent(events.live.id))! };
      assert.equal((await design$("owner", "live", "plain")).ok, true);
      assert.equal(await designOf("live"), "plain");
      const after = (await getEvent(events.live.id))!;
      assert.deepEqual({ ...after, designKey: 0, updatedAt: 0 }, { ...before, designKey: 0, updatedAt: 0 });
      assert.equal(await designOf("other"), DEFAULT_DESIGN_KEY);
    });

    it("refuses a design that isn't in the library, whoever asks", async () => {
      for (const bad of ["not-a-design", "", null, 7, { key: "plain" }]) {
        const result = await design$("owner", "live", bad);
        assert.equal(result.ok, false, String(bad));
      }
      assert.equal(await designOf("live"), "plain");
    });

    it("keeps a draft for the platform Admin, and an ended event for nobody, saying why", async () => {
      const draft = events.draft;
      for (const result of [await details$("owner", "draft", "Draft by owner"), await design$("owner", "draft", "plain")]) {
        assert.deepEqual(result, { ok: false, message: eventNotEditableReason(draft) });
      }
      assert.notEqual(await nameOf("draft"), "Draft by owner");
      assert.equal(await designOf("draft"), DEFAULT_DESIGN_KEY);
      assert.equal((await details$("platform", "draft", "Draft by Admin")).ok, true, "the Admin can");
      assert.equal(await nameOf("draft"), "Draft by Admin");
      assert.equal((await design$("platform", "draft", "plain")).ok, true);
      assert.equal(await designOf("draft"), "plain");

      for (const who of ["owner", "platform"] as const) {
        assert.deepEqual(await details$(who, "ended", "Too late"), { ok: false, message: eventNotEditableReason(events.ended) }, who);
        assert.deepEqual(await design$(who, "ended", "plain"), { ok: false, message: eventNotEditableReason(events.ended) }, who);
      }
      assert.notEqual(await nameOf("ended"), "Too late");
      assert.equal(await designOf("ended"), DEFAULT_DESIGN_KEY);
    });
  });

  describe("a disabled account", () => {
    it("is refused everywhere, even with a sign-in that was still valid", async () => {
      const owner = (await prisma.user.findFirstOrThrow({ where: { ownerEventId: events.live.id, displayUsername: "owner" } })).id;
      const name = (await getEvent(events.live.id))!.name;
      await prisma.user.update({ where: { id: owner }, data: { banned: true } });
      try {
        const slug = slugRequest(SLUGS.live);
        const mine = staff.live!.owner;
        assert.equal((await call(mine, () => sampleCard(new Request("http://localhost/x"), slug))).status, 401);
        assert.equal((await call(mine, () => downloadCards(new Request("http://localhost/x"), slugRequest(SLUGS.live)))).status, 401);
        assert.equal(await sentTo(() => call(mine, () => updateEventDetailsAction(SLUGS.live, details("Disabled owner")))), "not-found");
        assert.equal(await sentTo(() => call(mine, () => updateEventDesignAction(SLUGS.live, "plain"))), "not-found");
        assert.equal((await getEvent(events.live.id))!.name, name);
      } finally {
        await prisma.user.update({ where: { id: owner }, data: { banned: false } });
      }
    });
  });
});
