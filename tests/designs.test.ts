import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";

import type { EmailTheme } from "@/config/designs/types";
import { DEFAULT_DESIGN_KEY, DESIGNS, getDesign, isDesignKey } from "@/config/designs";
import { cardEmail, createAccessCardPdf } from "@/lib/access-card";
import { getEvent, updateEventDesign } from "@/lib/data/events";
import { prisma } from "@/lib/prisma";
import { contentStreams, readCard } from "./pdf-helpers";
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

      it("is the template for its own cards: page 1 is left as it was, and the text goes on page 2", async () => {
        const template = await PDFDocument.load(readFileSync(design.templatePath));
        const { doc, drawn } = await readCard(await card(key));
        assert.equal(doc.getPageCount(), 2);
        assert.deepEqual(contentStreams(doc, doc.getPage(0)), contentStreams(template, template.getPage(0)));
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

  it("are valid colours in every design, readable where they carry text, and complete", () => {
    for (const { key, design } of DESIGNS) {
      assert.deepEqual(Object.keys(design.email).sort(), [...KEYS].sort(), `${key} gives every colour`);
      for (const [name, value] of Object.entries(design.email)) assert.match(value, /^#[0-9a-f]{6}$/i, `${key}.${name}`);
      const { email } = design;
      assert.ok(contrast(email.onPrimary, email.primary) >= 4.5, `${key}: the line on the header is readable`);
      assert.ok(contrast("#ffffff", email.primary) >= 4.5, `${key}: the event's name (white) on the header is readable`);
      for (const name of ["primary", "ink", "body", "muted"] as const) {
        assert.ok(contrast(email[name], "#ffffff") >= 4.5, `${key}: ${name} on white is readable`);
      }
      assert.ok(contrast(email.primary, email.panel) >= 4.5, `${key}: the details on the panel are readable`);
    }
  });

  it("only the classic floral's label on its panel is below AA, which it keeps to leave event #1's email as it was", () => {
    for (const { key, design } of DESIGNS.filter((d) => d.key !== DEFAULT_DESIGN_KEY)) {
      assert.ok(contrast(design.email.label, design.email.panel) >= 4.5, `${key}: the small labels are readable`);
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
    assert.match(cards.slice(cards.indexOf("export async function createGuestAccessCard")), /designKey,\n\s+\}\);/, "download, all cards and resend");
    assert.match(cards.slice(cards.indexOf("export async function sendAccessCard")), /designKey: event\.designKey/, "the emailed card");
    assert.match(readFileSync("app/manage/[slug]/settings/sample-card/route.ts", "utf8"), /designKey: wanted \?\? access\.event\.designKey/);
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
