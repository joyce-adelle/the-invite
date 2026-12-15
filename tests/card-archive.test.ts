import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it, mock } from "node:test";

import { cardFiles } from "@/lib/card-archive";
import { approveGuest, createGuest, getGuestsWithCards, rejectGuest } from "@/lib/data/guests";
import { prisma } from "@/lib/prisma";
import { zipStream } from "@/lib/zip";
import { readCard } from "./pdf-helpers";
import { createTestEvent, deleteTestEvent } from "./test-event";
import type { Event } from "@/lib/generated/prisma/client";
import type { Guest } from "@/types/guest";

// "Download all cards": which guests get one, how each file is named, and that
// one bad card doesn't spoil the rest. Local database only.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const SLUG = "test-card-archive";
const OTHER = "test-card-archive-other";
const ADA = "test-archive-ada";
const BAYO = "test-archive-bayo";
const ELSEWHERE = "test-archive-elsewhere";

async function collect(files: AsyncIterable<{ name: string; data: Uint8Array }>) {
  const out: { name: string; data: Uint8Array }[] = [];
  for await (const file of files) out.push(file);
  return out;
}

describe("downloading every card", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;
  let other: Event;
  let guests: Record<string, Guest>;
  let counter = 0;

  const person = async (eventId: string, host: string, name: string, approve = true) => {
    const guest = await createGuest(eventId, { name, email: `archive${++counter}@archive-test.invalid`, invitedBy: host });
    return approve ? approveGuest(eventId, guest.id) : guest;
  };

  before(async () => {
    event = await createTestEvent(SLUG, { maxTables: 12, seatsPerTable: 2 });
    event = await prisma.event.update({ where: { id: event.id }, data: { venue: "The Hall, Ibadan", colourOfTheDay: "Blue" } });
    other = await createTestEvent(OTHER, { maxTables: 12, seatsPerTable: 2 });
    // Host ids are unique across the whole database, so each event's are its own.
    for (const [eventId, id, name, tables] of [
      [event.id, ADA, "Ada Family", [3, 4]],
      [event.id, BAYO, "Bayo Family", [7]],
      [other.id, ELSEWHERE, "Ada Family", [3, 4]],
    ] as const) {
      await prisma.host.create({
        data: { id, eventId, slug: id, name, capacity: tables.length * 2, tables: { create: tables.map((number) => ({ number, capacity: 2 })) } },
      });
    }
    guests = {
      tunde: await person(event.id, ADA, "Tunde Bakare"),
      tunde2: await person(event.id, ADA, "Tunde Bakare"), // same name, a different person
      ola: await person(event.id, ADA, "Ọlá Ṣọlá"),
      bayo: await person(event.id, BAYO, "Bayo Ade"),
      pending: await person(event.id, ADA, "Pending Person", false),
      rejected: await rejectGuest(event.id, (await person(event.id, ADA, "Rejected Person", false)).id),
      elsewhere: await person(other.id, ELSEWHERE, "Other Event Person"),
    };
  });
  after(async () => {
    await deleteTestEvent(SLUG);
    await deleteTestEvent(OTHER);
    await prisma.$disconnect();
  });

  describe("who has a card to download", () => {
    it("is every approved guest of the event, in table order, and nobody else", async () => {
      const found = await getGuestsWithCards(event.id);
      assert.deepEqual(
        found.map((g) => g.name).sort(),
        ["Bayo Ade", "Tunde Bakare", "Tunde Bakare", "Ọlá Ṣọlá"],
        "not the pending, the rejected, or another event's guest",
      );
      const tables = found.map((g) => g.tableNumber!);
      assert.deepEqual(tables, [...tables].sort((a, b) => a - b), "in table order");
    });

    it("can be limited to one host", async () => {
      assert.deepEqual((await getGuestsWithCards(event.id, BAYO)).map((g) => g.name), ["Bayo Ade"]);
      assert.equal((await getGuestsWithCards(event.id, ADA)).length, 3);
    });

    it("never gives another event's guest, and nothing for another event's host", async () => {
      assert.ok(!(await getGuestsWithCards(event.id)).some((g) => g.id === guests.elsewhere.id));
      assert.deepEqual(await getGuestsWithCards(event.id, ELSEWHERE), [], "that host isn't in this event");
      assert.deepEqual((await getGuestsWithCards(other.id)).map((g) => g.name), ["Other Event Person"]);
    });
  });

  describe("the files", () => {
    it("makes one two-page card per guest, with the event's venue and colour, named for the table and the guest", async () => {
      const files = await collect(cardFiles(await getGuestsWithCards(event.id), event));
      assert.equal(files.length, 4);
      const tables = files.map((f) => Number(f.name.match(/^Table (\d+)/)![1]));
      assert.deepEqual(tables, [...tables].sort((x, y) => x - y), "a folder sorts by table");
      assert.ok(files.every((f) => /^Table \d\d - .+\.pdf$/.test(f.name)), files.map((f) => f.name).join(", "));
      assert.ok(files.some((f) => f.name.startsWith("Table 07 - Bayo Ade")), "table numbers are padded to the event's width");
      for (const file of files) {
        const { doc, drawn } = await readCard(file.data);
        assert.equal(doc.getPageCount(), 2);
        const text = drawn.map((d) => d.text);
        assert.ok(text.includes("THE HALL, IBADAN") && text.includes("BLUE"), `${file.name} has the event's text`);
      }
    });

    it("keeps two guests with the same name, as two files", async () => {
      const files = await collect(cardFiles(await getGuestsWithCards(event.id, ADA), event));
      const names = files.map((f) => f.name);
      assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length, "no two files share a name");
      assert.equal(names.filter((n) => /Tunde Bakare/.test(n)).length, 2);
      assert.ok(names.some((n) => /Tunde Bakare \(2\)\.pdf$/.test(n)), names.join(", "));
    });

    it("puts each guest's own table and name on their own card", async () => {
      const files = await collect(cardFiles(await getGuestsWithCards(event.id, BAYO), event));
      assert.equal(files.length, 1);
      const { drawn } = await readCard(files[0].data);
      assert.ok(drawn.some((d) => d.text === "BAYO ADE") && drawn.some((d) => d.text === "TABLE 7"));
    });

    it("leaves out a card that can't be made, says which in a note, and still makes the rest", async () => {
      mock.method(console, "error", () => {});
      try {
        const all = await getGuestsWithCards(event.id);
        const files = await collect(
          cardFiles(all, event, async (guest) => {
            if (guest.id === guests.ola.id) throw new Error("the font went missing");
            return new Uint8Array([1, 2, 3]);
          }),
        );
        const names = files.map((f) => f.name);
        assert.equal(names.filter((n) => n.endsWith(".pdf")).length, 3);
        assert.ok(!names.some((n) => n.includes("Ọlá")));
        const note = files.find((f) => f.name === "CARDS-THAT-FAILED.txt");
        assert.ok(note, "a note is added");
        assert.match(Buffer.from(note.data).toString(), /Ọlá Ṣọlá \(table \d+\)/);
        assert.match(Buffer.from(note.data).toString(), /^These 1 guests'/);
      } finally {
        mock.restoreAll();
      }
    });

    it("adds no note when every card was made", async () => {
      const files = await collect(cardFiles(await getGuestsWithCards(event.id), event, async () => new Uint8Array([1])));
      assert.ok(!files.some((f) => f.name.endsWith(".txt")));
    });

    it("fails, rather than hand over a ZIP with only a note in it, when no card can be made", async () => {
      const all = await getGuestsWithCards(event.id);
      const failing = mock.method(console, "error", () => {});
      try {
        await assert.rejects(collect(cardFiles(all, event, async () => Promise.reject(new Error("no font")))), /No access card could be made/);
      } finally {
        failing.mock.restore();
      }
    });

    it("gives every file a name that fits, and a real PDF", async () => {
      const files = await collect(cardFiles(await getGuestsWithCards(event.id), event));
      assert.equal(files.length, 4);
      for (const file of files) {
        assert.ok(Buffer.byteLength(file.name) < 255, file.name);
        assert.ok(file.name.endsWith(".pdf") && !/[\\/]/.test(file.name), file.name);
        assert.equal(String.fromCharCode(...file.data.subarray(0, 5)), "%PDF-");
      }
    });

    it("makes a ZIP of them that reads back whole", async () => {
      const stream = zipStream(cardFiles(await getGuestsWithCards(event.id), event));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const view = new DataView(bytes.buffer);
      assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
      assert.equal(view.getUint16(bytes.length - 22 + 10, true), 4, "four files");
      assert.equal(String.fromCharCode(...bytes.subarray(0, 2)), "PK", "it starts like a ZIP");
    });
  });
});

// The route is a public endpoint that needs a session, so these guard its structure.
const route = readFileSync("app/manage/[slug]/cards/route.ts", "utf8");

describe("who may download every card", () => {
  it("asks for a manager of the event first, then checks the host belongs to it", () => {
    assert.match(route, /getEventAccess\(slug, EVENT_ROLE\.MANAGER\)/);
    assert.ok(route.indexOf("getEventAccess(") < route.indexOf("getGuestsWithCards("), "access first, then the guests");
    assert.match(route, /getHostName\(event\.id, parsed\.data\)/);
  });

  it("only reads guests of the verified event, never of one named in the request", () => {
    assert.match(route, /getGuestsWithCards\(event\.id, hostId\)/);
    assert.doesNotMatch(route, /searchParams\.get\("(event|slug|eventId)"\)/);
  });

  it("answers a stranger, a missing event and a signed-out visitor the same way", () => {
    assert.match(route, /if \(!access\) return problem\(401, "Please sign in again\."\)/);
  });

  it("is a read, so it works for an ended event, and is never cached", () => {
    assert.doesNotMatch(route, /requireEventWrite|eventAllowsWrites/);
    assert.match(route, /"Cache-Control": "private, no-store"/);
  });

  it("is offered on the dashboard to managers, following the host filter", () => {
    const dashboard = readFileSync("components/app/manage/dashboard.tsx", "utf8");
    assert.match(dashboard, /routes\.manageAllCards\(slug, host\?\.hostId\)/);
  });
});
