import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";

import type { EmailTheme } from "@/config/designs/types";
import { cardLook, DEFAULT_DESIGN_KEY, DESIGNS, frontLineText, getDesign, isDesignKey } from "@/config/designs";
import { cardEmail, createAccessCardPdf } from "@/lib/access-card";
import { getEvent, updateEventDesign } from "@/lib/data/events";
import { prisma } from "@/lib/prisma";
import { contentStreams, drawnText, readCard } from "./pdf-helpers";
import { createTestEvent, deleteTestEvent } from "./test-event";
import type { Event } from "@/lib/generated/prisma/client";
import type { Guest } from "@/types/guest";

// The library of card designs, and which one an event prints on.

describe("the library of designs", () => {
  it("has the default design, which is design #1", () => {
    assert.equal(DEFAULT_DESIGN_KEY, "classic-floral");
    assert.equal(DESIGNS[0].key, DEFAULT_DESIGN_KEY);
    assert.ok(isDesignKey(DEFAULT_DESIGN_KEY));
  });

  it("gives every design its own key, shaped as the database requires, and a name to show", () => {
    const keys = DESIGNS.map((d) => d.key);
    assert.equal(new Set(keys).size, keys.length, "keys are unique");
    for (const { key, name, description } of DESIGNS) {
      assert.match(key, /^[a-z0-9]+(-[a-z0-9]+)*$/, key);
      assert.ok(key.length <= 40, key);
      assert.ok(name.trim() && description.trim(), `${key} has a name and description`);
    }
  });

  it("falls back to the default for a missing or unknown key, so a card can always be made", () => {
    for (const key of [undefined, null, "", "removed-design", "CLASSIC-FLORAL"]) {
      assert.equal(getDesign(key).key, DEFAULT_DESIGN_KEY, String(key));
    }
    for (const { key } of DESIGNS) assert.equal(getDesign(key).key, key);
  });

  it("only knows the keys in the library", () => {
    for (const key of ["", "nope", 3, null, undefined, "__proto__", "constructor"]) assert.equal(isDesignKey(key), false, String(key));
  });
});

// Every design in the library has to pass the same checks, so adding one can't
// quietly break cards: its template, its letters, and keeping text off the QR code.
describe("every design in the library", () => {
  const card = (designKey: string, extra: { name?: string; venue?: string; colourOfTheDay?: string } = {}) =>
    createAccessCardPdf({
      id: "00000000-0000-4000-8000-000000000009",
      name: "Ọláwálé Ṣégun Adéyẹmí",
      hostName: "Adelusi Family",
      status: "APPROVED",
      tableNumber: 12,
      checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
      venue: "The Banquet Hall, Ibadan",
      colourOfTheDay: "White and gold",
      designKey,
      ...extra,
    });

  for (const { key, design } of DESIGNS) {
    describe(key, () => {
      it("has a two-page template, with text on the page the design names, and a font file", async () => {
        const template = await PDFDocument.load(readFileSync(design.templatePath));
        assert.equal(template.getPageCount(), 2);
        assert.ok(design.overlayPageIndex === 0 || design.overlayPageIndex === 1);
        assert.match(design.color, /^#[0-9a-f]{6}$/i);
        assert.ok(readFileSync(design.fontPath).length > 1000);
      });

      it("is the template for its own cards: page 1 keeps the template (adding only the front's words and frame), and the text goes on page 2", async () => {
        const template = await PDFDocument.load(readFileSync(design.templatePath));
        const { doc, drawn } = await readCard(await card(key));
        assert.equal(doc.getPageCount(), 2);
        const original = contentStreams(template, template.getPage(0));
        const front = contentStreams(doc, doc.getPage(0));
        // pdf-lib wraps the template's drawing in a save/restore ("q" … "Q") before adding to it.
        if (design.front || design.frame) assert.ok(front.join("\n").includes(original.join("\n")), "the template's own drawing is kept, unchanged");
        else assert.deepEqual(front, original, "a design without a front leaves page 1 exactly as it is");
        const text = drawn.map((run) => run.text).join("\n");
        for (const expected of ["ỌLÁWÁLÉ ṢÉGUN ADÉYẸMÍ", "ADELUSI FAMILY", "TABLE 12", "THE BANQUET HALL, IBADAN", "WHITE AND GOLD"]) {
          assert.ok(text.includes(expected), `${expected} is printed`);
        }
        assert.ok(!text.includes("?"), "the font has every letter, Yorùbá included");
      });

      it("keeps all its text clear of the QR code, even for a very long name, venue and colour", async () => {
        const { page2, drawn } = await readCard(
          await card(key, {
            name: "Oluwaseyi Adebayo Chukwuemeka-Olawale Ọmọ́lárá Ṣọlá Ẹ̀gbọ́n Adéyẹmí",
            venue: "The Marquee at the Banquet Hall of the International Conference Centre and Exhibition Grounds, Abuja",
            colourOfTheDay: "Royal blue with gold trim and a touch of emerald green",
          }),
        );
        const box = page2.getCropBox();
        const left = box.x + box.width - design.qr.right - design.qr.size;
        const bottom = box.y + design.qr.bottom;
        const top = bottom + design.qr.size;
        const metrics = fontkit.create(readFileSync(design.fontPath));
        const widthOf = (text: string, size: number) =>
          (metrics.layout(text).glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) / metrics.unitsPerEm) * size;
        assert.ok(drawn.length >= 12);
        for (const run of drawn) {
          const clearOfQr = !(run.x + widthOf(run.text, run.size) > left && run.y - run.size * 0.3 < top && run.y + run.size > bottom);
          assert.ok(clearOfQr, `"${run.text}" stays clear of the QR code`);
        }
      });
    });
  }
});

/** WCAG contrast ratio of two "#rrggbb" colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("the card email's colours", () => {
  const guest = { name: "Ada Lovelace", tableNumber: 4 } as Guest;
  const build = (theme: EmailTheme) => cardEmail(guest, "Adelusi Family", "Ìyá Òpékè @ 80", theme);
  const KEYS = Object.keys(getDesign(DEFAULT_DESIGN_KEY).design.email) as (keyof EmailTheme)[];

  it("fills every colour of the theme, and nothing else is a colour of its own", () => {
    // Ten made-up colours, so each one must show up, and no real design's colour may.
    const sentinel = Object.fromEntries(KEYS.map((key, i) => [key, `#0${(i + 1).toString(16)}0${(i + 1).toString(16)}0${(i + 1).toString(16)}`])) as EmailTheme;
    const html = build(sentinel).html.toLowerCase();
    for (const key of KEYS) assert.ok(html.includes(sentinel[key]), `${key} is used`);
    for (const { key, design } of DESIGNS) {
      for (const name of KEYS) assert.ok(!html.includes(design.email[name].toLowerCase()), `${key}.${name} is hard-coded`);
    }
    assert.ok(!html.includes("undefined"), "no colour is missing");
  });

  const themes = () =>
    DESIGNS.flatMap(({ key, design }) => [
      { key, email: design.email },
      ...(design.palette ?? []).map((colour) => ({ key: `${key}/${colour.key}`, email: colour.email })),
    ]);

  it("are valid colours in every design and every palette colour, readable where they carry text, and complete", () => {
    for (const { key, email } of themes()) {
      assert.deepEqual(Object.keys(email).sort(), [...KEYS].sort(), `${key} gives every colour`);
      for (const [name, value] of Object.entries(email)) assert.match(value, /^#[0-9a-f]{6}$/i, `${key}.${name}`);
      assert.ok(contrast(email.onPrimary, email.primary) >= 4.5, `${key}: the line on the header is readable`);
      assert.ok(contrast("#ffffff", email.primary) >= 4.5, `${key}: the event's name (white) on the header is readable`);
      for (const name of ["primary", "ink", "body", "muted"] as const) {
        assert.ok(contrast(email[name], "#ffffff") >= 4.5, `${key}: ${name} on white is readable`);
      }
      assert.ok(contrast(email.primary, email.panel) >= 4.5, `${key}: the details on the panel are readable`);
    }
  });

  it("only the classic floral's label on its panel is below AA, which it keeps to leave event #1's email as it was", () => {
    for (const { key, email } of themes().filter((t) => t.key !== DEFAULT_DESIGN_KEY)) {
      assert.ok(contrast(email.label, email.panel) >= 4.5, `${key}: the small labels are readable`);
    }
  });

  it("leave event #1's email exactly as it always was", () => {
    // A fingerprint of the email made before emails followed the design, for one
    // guest. It also covers the email's wording, so a deliberate change to the
    // copy changes the hash: check event #1's email is meant to change, then update it.
    const { html } = build(getDesign("classic-floral").design.email);
    assert.equal(createHash("sha256").update(html).digest("hex"), "cac5ca4f335873b71a08815acaf6e975a7688e81046fe3c1e21db6b2c72e95ca");
  });
});

describe("the Admin's page", () => {
  it("checks for the platform Admin before reading anything", () => {
    // The pages themselves are checked in tests/admin-console.test.ts (each reads only inside AdminShell).
    for (const action of ["approvePublishAction", "declinePublishAction"]) {
      const source = readFileSync("lib/actions/admin.ts", "utf8");
      const body = source.slice(source.indexOf(`export async function ${action}`));
      assert.ok(body.indexOf("getPlatformAdmin()") < body.indexOf("safeParse("), `${action} checks the Admin before reading input`);
    }
  });
});

describe("designs in a production build", () => {
  const config = readFileSync("next.config.ts", "utf8");

  it("have a picture for the chooser, and files that the build is told to include", () => {
    assert.match(config, /"\.\/template\/designs\/\*\*\/\*"/, "every file under template/designs");
    assert.match(config, /"\.\/template\/fonts\/\*\*\/\*"/, "every file under template/fonts");
    for (const { key, design } of DESIGNS) {
      assert.ok(existsSync(`public/designs/${key}.jpg`), `${key} has a picture: run npm run designs:previews`);
      assert.ok(design.templatePath.startsWith(`template/designs/${key}/`), `${key}'s template is in its own folder`);
      assert.ok(/^template\/(fonts|designs\/[a-z0-9-]+)\//.test(design.fontPath), `${key}'s font is where the build looks`);
    }
  });
});

describe("what a design lets an owner change", () => {
  it("has palette colours with unique keys shaped as the database allows, each readable on the card's paper", () => {
    for (const { key, design } of DESIGNS) {
      const palette = design.palette ?? [];
      assert.equal(new Set(palette.map((c) => c.key)).size, palette.length, `${key}: unique colour keys`);
      for (const colour of palette) {
        assert.match(colour.key, /^[a-z0-9]+(-[a-z0-9]+)*$/);
        assert.equal(colour.email.primary, colour.color, `${key}/${colour.key}: the email's header is the card's colour`);
        assert.ok(contrast(colour.color, "#fbf8f1") >= 7, `${key}/${colour.key}: dark enough for small text on the card`);
      }
      if (palette.length > 0) assert.equal(palette[0].color, design.color, `${key}: the first colour is the design's own`);
    }
  });

  it("has front lines within the database's 60 characters, with a label and a default", () => {
    for (const { key, design } of DESIGNS) {
      for (const line of design.front?.lines ?? []) {
        assert.ok(line.max >= 1 && line.max <= 60, `${key}.${line.key}`);
        assert.ok(line.label.trim() && line.default.trim(), `${key}.${line.key}`);
      }
      assert.equal(new Set((design.front?.lines ?? []).map((l) => l.key)).size, design.front?.lines.length ?? 0);
    }
  });

  it("picks the chosen palette colour, the first for an unknown one, and the design's own without a palette", () => {
    const plainDesign = getDesign("plain").design;
    assert.equal(cardLook(plainDesign, "navy").color, "#1f3a5f");
    assert.equal(cardLook(plainDesign, "navy").email.primary, "#1f3a5f");
    assert.equal(cardLook(plainDesign, "gone").colourKey, plainDesign.palette![0].key);
    assert.equal(cardLook(plainDesign, null).color, plainDesign.color);
    const floral = getDesign(DEFAULT_DESIGN_KEY).design;
    assert.deepEqual(cardLook(floral, "navy"), { color: floral.color, email: floral.email, colourKey: null });
  });

  it("fills a front line from what the owner wrote, or its default (the event's name)", () => {
    const [small, title] = getDesign("plain").design.front!.lines;
    assert.equal(frontLineText(small, null, "Ada's Party"), "YOU ARE INVITED TO");
    assert.equal(frontLineText(small, "  with love ", "Ada's Party"), "WITH LOVE");
    assert.equal(frontLineText(title, "", "Ada's Party"), "Ada's Party");
    assert.equal(frontLineText(title, "Our Big Day", "Ada's Party"), "Our Big Day");
  });

  it("leaves a classic floral card exactly as it was, whatever look fields the event has stored", async () => {
    const base = {
      id: "x",
      name: "Ada",
      hostName: "Host",
      status: "APPROVED" as const,
      tableNumber: 1,
      checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
      designKey: DEFAULT_DESIGN_KEY,
    };
    const hash = async (extra: Record<string, string>) =>
      createHash("sha256").update(await createAccessCardPdf({ ...base, ...extra })).digest("hex");
    assert.equal(await hash({ cardLine1: "Hello", cardLine2: "Title", cardColourKey: "navy", eventName: "Ada's Party" }), await hash({}));
  });

  it("prints a line of only invisible characters as its default, and an unknown colour in the design's first", async () => {
    const make = (extra: Record<string, string>) =>
      createAccessCardPdf({
        id: "x",
        name: "Ada",
        hostName: "Host",
        status: "APPROVED",
        tableNumber: 1,
        checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
        designKey: "plain",
        eventName: "Ada's Party",
        ...extra,
      });
    const doc = await PDFDocument.load(await make({ cardLine2: "\u2060\u00ad", cardColourKey: "removed-colour" }));
    assert.deepEqual(drawnText(doc, doc.getPage(0)).map((d) => d.text), ["YOU ARE INVITED TO", "Ada's Party", "PRESENT THIS CARD AT THE DOOR"]);
    const green = await PDFDocument.load(await make({}));
    assert.equal(contentStreams(doc, doc.getPage(1)).join("\n"), contentStreams(green, green.getPage(1)).join("\n"), "the first colour, green");
  });

  it("prints the front's lines in the chosen colour, wrapping a long title and keeping it inside the frame", async () => {
    const make = (extra: Record<string, string>) =>
      createAccessCardPdf({
        id: "x",
        name: "Ada",
        hostName: "Host",
        status: "APPROVED",
        tableNumber: 1,
        checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
        designKey: "plain",
        eventName: "Ada's Party",
        ...extra,
      });
    const frontOf = async (pdf: Uint8Array) => {
      const doc = await PDFDocument.load(pdf);
      return { doc, drawn: drawnText(doc, doc.getPage(0)), stream: contentStreams(doc, doc.getPage(0)).join("\n") };
    };
    const plainCard = await frontOf(await make({}));
    assert.deepEqual(plainCard.drawn.map((d) => d.text), ["YOU ARE INVITED TO", "Ada's Party", "PRESENT THIS CARD AT THE DOOR"]);
    const navy = await frontOf(await make({ cardColourKey: "navy", cardLine2: "The Grand Celebration of the Eightieth Birthday of Our Mother" }));
    assert.match(navy.stream, /0\.12\d* 0\.22\d* 0\.37\d* (rg|RG)/, "drawn in navy");
    const titleRuns = navy.drawn.filter((d) => d.size > 10);
    assert.equal(titleRuns.length, 2, "a long title takes two lines");
    const box = navy.doc.getPage(0).getCropBox();
    const metrics = fontkit.create(readFileSync(getDesign("plain").design.fontPath));
    for (const run of navy.drawn) {
      const width = (metrics.layout(run.text).glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) / metrics.unitsPerEm) * run.size;
      assert.ok(run.x >= box.x + 8 && run.x + width <= box.x + box.width - 8, `"${run.text}" stays inside the frame`);
    }
  });
});

describe("making cards in different designs", () => {
  const page1 = async (designKey: string | null) => {
    const { doc, page1 } = await readCard(
      await createAccessCardPdf({
        id: "00000000-0000-4000-8000-000000000009",
        name: "Ada Lovelace",
        hostName: "Adelusi Family",
        status: "APPROVED",
        tableNumber: 3,
        checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
        designKey,
      }),
    );
    return contentStreams(doc, page1).join("\n");
  };

  it("uses each design's own template, whatever order they are made in", async () => {
    const [classic, plain] = [await page1("classic-floral"), await page1("plain")];
    assert.notEqual(classic, plain, "the two designs have different fronts");
    assert.equal(await page1("plain"), plain);
    assert.equal(await page1("classic-floral"), classic);
    assert.equal(await page1("plain"), plain);
  });

  it("prints on the default design for a key that isn't in the library, so a removed design can't stop a card", async () => {
    const classic = await page1("classic-floral");
    for (const key of ["removed-design", null]) assert.equal(await page1(key), classic, String(key));
  });
});

describe("every way of making a card uses the event's design", () => {
  it("passes the event's designKey when downloading, emailing and making a sample card", () => {
    const cards = readFileSync("lib/access-card.ts", "utf8");
    const cardText = cards.slice(cards.indexOf("export function cardTextOf"));
    for (const field of ["designKey", "cardLine1", "cardLine2", "cardColourKey", "venue", "colourOfTheDay"]) {
      assert.match(cardText.slice(0, 400), new RegExp(`${field}: event\\.${field}`), `the card takes ${field} from its event`);
    }
    assert.match(cards.slice(cards.indexOf("export async function createGuestAccessCard")), /\.\.\.cardTextOf\(event\),\n\s+\}\);/, "download, all cards and resend");
    assert.match(cards.slice(cards.indexOf("export async function sendAccessCard")), /\.\.\.cardTextOf\(event\)/, "the emailed card");
    assert.match(cards.slice(cards.indexOf("export async function sendAccessCard")), /cardLook\(getDesign\(event\.designKey\)\.design, event\.cardColourKey\)\.email/, "the email's colours");
    const sample = readFileSync("app/manage/[slug]/settings/sample-card/route.ts", "utf8");
    assert.match(sample, /\.\.\.cardTextOf\(access\.event\),\n\s+designKey: wanted \?\? access\.event\.designKey/);
  });
});

const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
const SLUG = "test-designs";

describe("choosing an event's design", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let event: Event;
  before(async () => {
    event = await createTestEvent(SLUG, { status: "PUBLISHED", emailEnabled: false, maxTables: 5, seatsPerTable: 4 });
  });
  after(async () => {
    await deleteTestEvent(SLUG);
    await prisma.$disconnect();
  });

  it("starts on the default design", () => {
    assert.equal(event.designKey, DEFAULT_DESIGN_KEY);
  });

  it("saves a design from the library, and changes nothing else about the event", async () => {
    const other = DESIGNS.find((d) => d.key !== DEFAULT_DESIGN_KEY) ?? DESIGNS[0];
    const saved = await updateEventDesign(event.id, other.key);
    assert.equal(saved?.designKey, other.key);
    const without = (e: Event) => ({ ...e, designKey: undefined, updatedAt: undefined });
    assert.deepEqual(without((await getEvent(event.id))!), without(event));
  });

  it("refuses a key that isn't in the library, and leaves the design as it was", async () => {
    const was = (await getEvent(event.id))!.designKey;
    await assert.rejects(updateEventDesign(event.id, "not-in-the-library"), /isn't a card design/);
    assert.equal((await getEvent(event.id))!.designKey, was);
  });

  it("gives null for an event that doesn't exist", async () => {
    assert.equal(await updateEventDesign("00000000-0000-4000-8000-0000000000ff", DEFAULT_DESIGN_KEY), null);
  });

  it("doesn't change an event that has ended", async () => {
    await prisma.event.update({ where: { id: event.id }, data: { status: "ARCHIVED" } });
    try {
      assert.equal(await updateEventDesign(event.id, DEFAULT_DESIGN_KEY), null);
    } finally {
      await prisma.event.update({ where: { id: event.id }, data: { status: "PUBLISHED" } });
    }
  });
});
