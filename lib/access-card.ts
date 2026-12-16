import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import fontkit, { type Font as ShapingFont } from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { cardLook, frontLineText, getDesign } from "@/config/designs";
import type { CardDesign, EmailTheme, FrontLine, NameField, TextBlock } from "@/config/designs/types";
import { checkInUrl, createCheckInQr } from "@/lib/check-in/check-in";
import { ensureCheckInToken } from "@/lib/data/check-in";
import { getEvent } from "@/lib/data/events";
import type { Event } from "@/lib/generated/prisma/client";
import { getHostName } from "@/lib/data/hosts";
import { sendEmail, type EmailClient } from "@/lib/email";
import { GuestStatus, type Guest } from "@/types/guest";

// Access cards. The card is built from ONE template for the whole event:
// page 1 is kept untouched and the host's name, the guest's name and the table
// are drawn onto page 2. Every card is made in memory from a fresh copy of the template, the
// source files are never modified, and nothing generated is stored.

/**
 * What a card is made from: the guest, the name of the host who invited them,
 * and the address its QR code opens (which carries the guest's check-in token).
 */
export type AccessCardDetails = Pick<Guest, "id" | "name" | "status" | "tableNumber"> & {
  hostName: string;
  checkInUrl: string;
  /** The event's venue and colour of the day. Missing or empty leaves that block off the card. */
  venue?: string | null;
  colourOfTheDay?: string | null;
  /** Which design to print on (config/designs.ts). Missing or unknown gives the default. */
  designKey?: string | null;
  /** The owner's touches, for a design that offers them: the front's lines and a palette colour. */
  cardLine1?: string | null;
  cardLine2?: string | null;
  cardColourKey?: string | null;
  /** The event's name, for a front line whose default it is. */
  eventName?: string;
};

// Each design's template and font are read once per server process.
type Assets = { template: Uint8Array; fontBytes: Uint8Array; shaping: ShapingFont };
const assets = new Map<string, Promise<Assets>>();

// The paths come from config, which the build can't follow, so the files are
// listed in next.config.ts (outputFileTracingIncludes) and the comments below
// stop the build treating this as "might read anything in the project".
const assetPath = (file: string) => path.join(/* turbopackIgnore: true */ process.cwd(), file);

function loadAssets(design: CardDesign) {
  const cacheKey = `${design.templatePath}|${design.fontPath}`;
  let loaded = assets.get(cacheKey);
  if (!loaded) {
    loaded = Promise.all([readFile(assetPath(design.templatePath)), readFile(assetPath(design.fontPath))]).then(
      ([template, fontBytes]) => ({ template, fontBytes, shaping: fontkit.create(fontBytes) }),
      (error) => {
        assets.delete(cacheKey); // try again next time rather than caching the failure
        throw error;
      },
    );
    assets.set(cacheKey, loaded);
  }
  return loaded;
}

function colourOf(hexColour: string) {
  const hex = hexColour.replace("#", "");
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return rgb(channel(0), channel(2), channel(4));
}

const ELLIPSIS = "…";

/** Far more than fits on the card; stops a runaway name from making layout slow. */
const MAX_NAME_CHARACTERS = 150;

/** Plain, printable, uppercase text, as the design shows every value. */
function tidyName(name: string): string {
  return Array.from(
    name
      .normalize("NFC")
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cf}]/gu, "") // control, zero-width and direction-override characters
      .trim()
      .toLocaleUpperCase("en"),
  )
    .slice(0, MAX_NAME_CHARACTERS)
    .join("")
    .trimEnd();
}

/** Characters the card font can't print are shown as "?" instead of an empty box. */
function printable(text: string, supported: ReadonlySet<number>): string {
  return Array.from(text, (char) => (supported.has(char.codePointAt(0)!) ? char : "?")).join("");
}

// A letter plus any combining marks on it (such as the tone mark on Ẹ̀ or Ọ́).
// pdf-lib draws marks without the font's positioning data, which hides them
// inside the letter below, so they are placed here from the font's own offsets.
type Cluster = { base: string; marks: { char: string; dx: number; dy: number }[] };

/** `dx` and `dy` are in thousandths of the font size. */
function shape(text: string, shaping: ShapingFont): Cluster[] {
  return (text.match(/\P{M}\p{M}*/gu) ?? []).map((cluster) => {
    const [base, ...marks] = Array.from(cluster);
    if (marks.length === 0) return { base, marks: [] };

    // Offsets only mean something while each mark is still its own glyph.
    const run = shaping.layout(cluster);
    const aligned = run.glyphs.length === marks.length + 1;
    return {
      base,
      marks: marks.map((char, i) => ({
        char,
        dx: aligned ? run.positions[i + 1].xOffset : 0,
        dy: aligned ? run.positions[i + 1].yOffset : 0,
      })),
    };
  });
}

const plain = (clusters: Cluster[]) => clusters.map((cluster) => cluster.base).join("");

// Everything below works on whole letters (clusters), so a mark is never
// separated from its letter. Marks have no width, so the plain letters give a
// line's width.
const SPACE: Cluster = { base: " ", marks: [] };

/** Cuts a line short with "…" until it fits. */
function ellipsize(line: Cluster[], widthOf: (line: Cluster[]) => number, maxWidth: number): Cluster[] {
  if (widthOf(line) <= maxWidth) return line;
  for (let length = line.length - 1; length > 0; length--) {
    const kept = line.slice(0, length);
    while (kept.length > 0 && kept[kept.length - 1].base === " ") kept.pop();
    const shortened = [...kept, { base: ELLIPSIS, marks: [] }];
    if (widthOf(shortened) <= maxWidth) return shortened;
  }
  return [{ base: ELLIPSIS, marks: [] }];
}

/** Breaks text into lines of at most `maxWidth`, between words where possible. */
function wrap(clusters: Cluster[], widthOf: (line: Cluster[]) => number, maxWidth: number): Cluster[][] {
  const words: Cluster[][] = [[]];
  for (const cluster of clusters) {
    if (cluster.base !== " ") words[words.length - 1].push(cluster);
    else if (words[words.length - 1].length > 0) words.push([]);
  }

  const lines: Cluster[][] = [];
  let line: Cluster[] = [];
  for (const word of words.filter((w) => w.length > 0)) {
    const attempt = line.length > 0 ? [...line, SPACE, ...word] : word;
    if (widthOf(attempt) <= maxWidth) {
      line = attempt;
      continue;
    }
    if (line.length > 0) lines.push(line);

    // A single word wider than a line is broken where it has to be.
    let rest = word;
    while (widthOf(rest) > maxWidth && rest.length > 1) {
      let length = rest.length - 1;
      while (length > 1 && widthOf(rest.slice(0, length)) > maxWidth) length--;
      lines.push(rest.slice(0, length));
      rest = rest.slice(length);
    }
    line = rest;
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

type NameLayout = { lines: Cluster[][]; size: number; baselines: number[] };

/**
 * Fits a name in its area: one line at full size if it fits, otherwise one
 * line shrunk to fit, otherwise two lines at the smallest size, and only then
 * the end of the second line is shortened with "…".
 */
function layoutName(
  clusters: Cluster[],
  font: PDFFont,
  { size, minSize, maxWidth, baseline, twoLines }: NameField,
): NameLayout {
  const widthAt = (at: number) => (line: Cluster[]) => font.widthOfTextAtSize(plain(line), at);

  const width = widthAt(size)(clusters);
  if (width <= maxWidth) return { lines: [clusters], size, baselines: [baseline] };

  // Width grows in step with the size, so the size that fits is a simple ratio.
  const fitted = size * (maxWidth / width);
  if (fitted >= minSize) return { lines: [clusters], size: fitted, baselines: [baseline] };

  const [first, ...rest] = wrap(clusters, widthAt(minSize), maxWidth);
  const remainder = rest.flatMap((line, i) => (i === 0 ? line : [SPACE, ...line]));
  return {
    lines: [first, ellipsize(remainder, widthAt(minSize), maxWidth)],
    size: minSize,
    baselines: [twoLines.baseline, twoLines.baseline + twoLines.lineHeight],
  };
}

/** What `layoutBlock` needs: sizes, the width and the lines' baselines. */
type Fit = Pick<TextBlock, "size" | "minSize" | "maxWidth" | "baselines">;

/**
 * Fits an event's text in its block: at full size if it fits the lines the
 * block has, otherwise a little smaller each step down to `minSize`, and only
 * then is the end of the last line shortened with "…".
 */
function layoutBlock(clusters: Cluster[], font: PDFFont, { size, minSize, maxWidth, baselines }: Fit): NameLayout {
  const widthAt = (at: number) => (line: Cluster[]) => font.widthOfTextAtSize(plain(line), at);
  const maxLines = baselines.length;

  for (let at = size; at >= minSize; at = Math.round((at - 0.1) * 100) / 100) {
    const lines = wrap(clusters, widthAt(at), maxWidth);
    if (lines.length <= maxLines) return { lines, size: at, baselines: baselines.slice(0, lines.length) };
  }

  const lines = wrap(clusters, widthAt(minSize), maxWidth);
  const kept = lines.slice(0, maxLines - 1);
  const remainder = lines.slice(maxLines - 1).flatMap((line, i) => (i === 0 ? line : [SPACE, ...line]));
  return { lines: [...kept, ellipsize(remainder, widthAt(minSize), maxWidth)], size: minSize, baselines };
}

type Colour = ReturnType<typeof rgb>;

/** Like `tidyName`, without the capitals: a front line keeps its own case unless the design says otherwise. */
function tidyFront(text: string): string {
  return Array.from(
    text
      .normalize("NFC")
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cf}]/gu, "")
      .trim(),
  )
    .slice(0, MAX_NAME_CHARACTERS)
    .join("")
    .trimEnd();
}

/**
 * Fits a front line: one line, smaller down to `oneLineMinSize`; then (when the
 * line has them) two lines, smaller down to `minSize`; then cut short with "…".
 */
function layoutFront(clusters: Cluster[], font: PDFFont, line: FrontLine): NameLayout {
  const fit = (size: number, minSize: number, baselines: number[]): Fit => ({ size, minSize, maxWidth: line.maxWidth, baselines });
  const single = layoutBlock(clusters, font, fit(line.size, line.oneLineMinSize, [line.baseline]));
  const fitsWhole = single.lines.length === 1 && plain(single.lines[0]) === plain(clusters);
  if (fitsWhole) return single;
  if (!line.twoLines) return layoutBlock(clusters, font, fit(line.size, line.minSize, [line.baseline]));
  return layoutBlock(clusters, font, fit(line.oneLineMinSize, line.minSize, line.twoLines));
}

function draw(page: PDFPage, font: PDFFont, color: Colour, text: string, x: number, baseline: number, size: number) {
  // Positions in the config are measured down from the top of the visible card.
  // The page's visible area doesn't start at y = 0 in this template, so go
  // from its crop box rather than assuming the origin.
  const box = page.getCropBox();
  page.drawText(text, { x: box.x + x, y: box.y + box.height - baseline, size, font, color });
}

/** Draws the letters, then each combining mark where the font says it belongs. */
function drawClusters(
  page: PDFPage,
  font: PDFFont,
  color: Colour,
  clusters: Cluster[],
  x: number,
  baseline: number,
  size: number,
) {
  draw(page, font, color, plain(clusters), x, baseline, size);

  clusters.forEach((cluster, index) => {
    if (cluster.marks.length === 0) return;
    // A mark starts where its letter ends, then moves by the font's offsets.
    const letterEnd = x + font.widthOfTextAtSize(plain(clusters.slice(0, index + 1)), size);
    for (const mark of cluster.marks) {
      draw(page, font, color, mark.char, letterEnd + (mark.dx * size) / 1000, baseline - (mark.dy * size) / 1000, size);
    }
  });
}

/**
 * The access card as PDF bytes, ready to attach to an email or send as a
 * download. Throws if the guest isn't an approved guest with a table, or if
 * the template or font can't be read; nothing is written to disk.
 */
export async function createAccessCardPdf(card: AccessCardDetails): Promise<Uint8Array> {
  if (card.status !== GuestStatus.APPROVED || card.tableNumber === null) {
    throw new Error(`Guest ${card.id} isn't approved with a table, so has no access card.`);
  }

  const design = getDesign(card.designKey).design;
  const color = colourOf(cardLook(design, card.cardColourKey).color);
  const { template, fontBytes, shaping } = await loadAssets(design);

  // A fresh in-memory copy for every card; the template itself is never changed.
  const doc = await PDFDocument.load(template, { updateMetadata: false });
  if (doc.getPageCount() !== 2) {
    throw new Error(`The access card template must have two pages, but has ${doc.getPageCount()}.`);
  }

  doc.registerFontkit(fontkit);
  // Embedded whole: pdf-lib's own subsetting drops glyphs for this font. The
  // file is already a small Latin subset (template/fonts/README.md).
  const font = await doc.embedFont(fontBytes, { subset: false });
  const supported = new Set(font.getCharacterSet());
  const page = doc.getPage(design.overlayPageIndex);

  // A frame in the chosen colour, on both sides.
  if (design.frame) {
    for (const side of doc.getPages()) {
      const box = side.getCropBox();
      const { inset, width } = design.frame;
      side.drawRectangle({
        x: box.x + inset,
        y: box.y + inset,
        width: box.width - 2 * inset,
        height: box.height - 2 * inset,
        borderColor: color,
        borderWidth: width,
      });
    }
  }

  // The front's words: the owner's lines (or their defaults), fixed words and a rule, centred.
  if (design.front) {
    const front = doc.getPage(design.overlayPageIndex === 0 ? 1 : 0);
    const box = front.getCropBox();
    const centred = (clusters: Cluster[], baseline: number, size: number) =>
      drawClusters(front, font, color, clusters, (box.width - font.widthOfTextAtSize(plain(clusters), size)) / 2, baseline, size);
    for (const line of design.front.lines) {
      const written = line.key === "line1" ? card.cardLine1 : card.cardLine2;
      const text = printable(tidyFront(frontLineText(line, written, card.eventName ?? "")), supported);
      if (!text) continue;
      const layout = layoutFront(shape(text, shaping), font, line);
      layout.lines.forEach((l, i) => centred(l, layout.baselines[i], layout.size));
    }
    for (const fixed of design.front.fixed) centred(shape(fixed.text, shaping), fixed.baseline, fixed.size);
    if (design.front.rule) {
      const { baseline, width } = design.front.rule;
      const y = box.y + box.height - baseline;
      front.drawLine({ start: { x: box.x + (box.width - width) / 2, y }, end: { x: box.x + (box.width + width) / 2, y }, thickness: 0.8, color });
    }
  }

  for (const label of design.staticText) {
    draw(page, font, color, label.text, label.x, label.baseline, label.size);
  }

  // The event's own text, each under its label. No text, no label.
  for (const [text, block] of [
    [card.venue, design.venue],
    [card.colourOfTheDay, design.colourOfTheDay],
  ] as const) {
    const tidy = text ? printable(tidyName(text), supported) : "";
    if (!tidy) continue;
    draw(page, font, color, block.label.text, block.label.x, block.label.baseline, block.label.size);
    const layout = layoutBlock(shape(tidy, shaping), font, block);
    layout.lines.forEach((line, i) => drawClusters(page, font, color, line, block.x, layout.baselines[i], layout.size));
  }

  // The host's name (under "Guest Type") and the guest's own name.
  for (const [text, field] of [
    [card.hostName, design.hostName],
    [card.name, design.guestName],
  ] as const) {
    const layout = layoutName(shape(printable(tidyName(text), supported), shaping), font, field);
    layout.lines.forEach((line, i) => {
      drawClusters(page, font, color, line, field.x, layout.baselines[i], layout.size);
    });
  }

  const table = design.tableNumber;
  draw(page, font, color, `${table.prefix} ${card.tableNumber}`, table.x, table.baseline, table.size);

  // The check-in QR code, bottom right. Its picture already has its white quiet zone.
  const qr = await doc.embedPng(await createCheckInQr(card.checkInUrl));
  const box = page.getCropBox();
  page.drawImage(qr, {
    x: box.x + box.width - design.qr.right - design.qr.size,
    y: box.y + design.qr.bottom,
    width: design.qr.size,
    height: design.qr.size,
  });

  return doc.save();
}

/**
 * The characters of a front line, as the card would print it, that the design's
 * font can't print (they would come out as "?"), each once, in order. Spaces,
 * invisible characters (which the card drops) and marks such as tone marks and
 * emoji variation selectors don't count.
 */
export async function unprintableCharacters(designKey: string | null, line: FrontLine, written: string, eventName: string): Promise<string[]> {
  const { shaping } = await loadAssets(getDesign(designKey).design);
  const supported = new Set(shaping.characterSet);
  const printed = tidyFront(frontLineText(line, written, eventName));
  const missing = Array.from(printed.normalize("NFC")).filter((char) => !/[\s\p{M}]/u.test(char) && !supported.has(char.codePointAt(0)!));
  return [...new Set(missing)];
}

/** The name of the host who invited the guest. Throws if the host can't be found. */
async function hostNameOf(guest: Guest): Promise<string> {
  // Hidden hosts too: a guest's card names their host whether or not it takes new requests.
  const hostName = await getHostName(guest.eventId, guest.invitedBy);
  if (!hostName) throw new Error(`Guest ${guest.id}'s host "${guest.invitedBy}" no longer exists.`);
  return hostName;
}

/**
 * What the card's QR code opens, from the guest's own check-in token. A guest
 * approved before QR codes existed gets their token here, once; everyone else's
 * is simply read, so regenerating or resending a card never changes it.
 */
async function checkInUrlOf(guest: Guest): Promise<string> {
  // Checked first, so a guest with no card is refused for that reason.
  if (guest.status !== GuestStatus.APPROVED || guest.tableNumber === null) {
    throw new Error(`Guest ${guest.id} isn't approved with a table, so has no access card.`);
  }
  return checkInUrl(guest.checkInToken ?? (await ensureCheckInToken(guest.eventId, guest.id)));
}

/** What the card says about the event itself. */
export type EventCardText = Pick<Event, "name" | "venue" | "colourOfTheDay" | "designKey" | "cardLine1" | "cardLine2" | "cardColourKey">;

/** What the card takes from its event. */
export function cardTextOf(event: EventCardText) {
  return {
    venue: event.venue,
    colourOfTheDay: event.colourOfTheDay,
    designKey: event.designKey,
    cardLine1: event.cardLine1,
    cardLine2: event.cardLine2,
    cardColourKey: event.cardColourKey,
    eventName: event.name,
  };
}

/** The event's text for its cards. Throws if the event can't be found. */
async function eventTextOf(eventId: string): Promise<EventCardText> {
  const event = await getEvent(eventId);
  if (!event) throw new Error(`Event ${eventId} no longer exists.`);
  return event;
}

/**
 * The card for a guest, naming the host who invited them and carrying their
 * event's venue and colour. Throws if the host or event can't be found. Pass
 * `eventText` when making many cards for one event, to read it once.
 */
export async function createGuestAccessCard(guest: Guest, eventText?: EventCardText): Promise<Uint8Array> {
  const event = eventText ?? (await eventTextOf(guest.eventId));
  return createAccessCardPdf({
    ...guest,
    hostName: await hostNameOf(guest),
    checkInUrl: await checkInUrlOf(guest),
    ...cardTextOf(event),
  });
}

// --- The email ---

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A safe file name for the attachment, e.g. "access-card-ada-lovelace.pdf". */
function attachmentName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `access-card-${slug || "guest"}.pdf`;
}

/** The inline QR image in the email is referenced by this id (`cid:`) in the HTML. */
const QR_CONTENT_ID = "check-in-qr";

/**
 * The one email every guest gets
 */
// Exported so tests can check the email without sending it.
export function cardEmail(guest: Guest, hostName: string, eventName: string, theme: EmailTheme) {
  const t = theme;
  const subject = `Your access card for ${eventName}`;
  const table = `Table ${guest.tableNumber}`;

  const greeting = `Dear ${guest.name},`;
  const welcome = `We are delighted to welcome you to ${eventName}, and so glad you will be celebrating with us.`;
  const note =
    "Your personal access card is attached to this email as a PDF. Please keep it safe and bring it with you, printed or on your phone, as you will need it at the entrance. Each card admits one guest.";
  const qrNote =
    "At the event, show the QR code on your attached card, or the one in this email, at the entrance.";
  const closing = "With warm wishes,";
  const details: [string, string][] = [
    ["Guest Type", hostName],
    ["Your table", table],
  ];

  const text = [
    greeting,
    welcome,
    details.map(([label, value]) => `${label}: ${value}`).join("\n"),
    note,
    qrNote,
    `${closing}\n${eventName}`,
  ].join("\n\n");

  // Email clients ignore most modern CSS, so this is the classic safe build:
  // nested tables, inline styles and web-safe fonts, centred in a 560px card.
  const serif = "Georgia,'Times New Roman',serif";
  const sans = "Helvetica,Arial,sans-serif";
  const e = escapeHtml;

  const detailCells = details
    .map(
      ([label, value], index) =>
        `<td align="center" valign="top" width="50%" style="padding:18px 12px;${index === 0 ? `border-right:1px solid ${t.line};` : ""}">
<div style="font-family:${sans};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${t.label}">${e(label)}</div>
<div style="font-family:${serif};font-size:20px;line-height:26px;font-weight:bold;color:${t.primary};padding-top:6px">${e(value)}</div>
</td>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background-color:${t.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${t.page}">${e(`Your access card is attached. ${table}, ${hostName}.`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${t.page}" style="background-color:${t.page}">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td align="center" bgcolor="${t.primary}" style="background-color:${t.primary};border-radius:10px 10px 0 0;padding:36px 28px 30px">
<div style="font-family:${sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:${t.onPrimary}">Your access card</div>
<div style="font-family:${serif};font-size:30px;line-height:38px;color:#ffffff;padding:10px 0 18px">${e(eventName)}</div>
<div style="height:2px;width:56px;background-color:${t.accent};line-height:2px;font-size:2px">&nbsp;</div>
</td></tr>
<tr><td bgcolor="#ffffff" style="background-color:#ffffff;border-radius:0 0 10px 10px;padding:34px 36px 38px;font-family:${sans};font-size:15px;line-height:25px;color:${t.ink}" align="center">
<p style="margin:0 0 14px;font-family:${serif};font-size:22px;line-height:30px;color:${t.primary}">${e(greeting)}</p>
<p style="margin:0 0 26px;color:${t.body}">${e(welcome)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${t.panel}" style="background-color:${t.panel};border:1px solid ${t.line};border-radius:8px;margin:0 0 26px">
<tr>${detailCells}</tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 12px">
<tr><td align="center" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid ${t.line};border-radius:8px;padding:10px">
<img src="cid:${QR_CONTENT_ID}" width="176" height="176" alt="Your check-in QR code" style="display:block;width:176px;height:176px;border:0">
</td></tr>
</table>
<p style="margin:0 0 20px;font-size:13px;line-height:21px;color:${t.muted}">${e(qrNote)}</p>
<p style="margin:0 0 28px;font-size:14px;line-height:23px;color:${t.muted}">${e(note)}</p>
<div style="height:1px;width:56px;background-color:${t.line};line-height:1px;font-size:1px;margin:0 auto 22px">&nbsp;</div>
<p style="margin:0 0 4px;color:${t.muted}">${e(closing)}</p>
<p style="margin:0;font-family:${serif};font-size:18px;color:${t.primary}">${e(eventName)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { subject, text, html };
}

/**
 * Emails the guest their access card as a PDF attachment, with the same
 * check-in QR code shown in the email itself: the card is
 * generated now, from the guest as they are now, so a changed table shows on
 * it. Resolves once Resend has accepted the email and throws if it didn't, so
 * callers record SENT or FAILED from the outcome. A card that can't be
 * generated, or a missing or invalid email configuration, counts as a failed
 * send. Only approved guests have a card, so anyone else throws before
 * anything is sent.
 *
 * `client` is for tests: they pass a stand-in so nothing is ever really sent.
 */
export async function sendAccessCard(
  guest: Guest,
  { client }: { client?: EmailClient } = {},
): Promise<{ id: string }> {
  const hostName = await hostNameOf(guest);
  // One address for both: the QR code in the PDF and the one in the email.
  const url = await checkInUrlOf(guest);
  const event = await getEvent(guest.eventId);
  if (!event) throw new Error(`Guest ${guest.id}'s event no longer exists.`);
  const eventName = event.name;
  const pdf = await createAccessCardPdf({
    ...guest,
    hostName,
    checkInUrl: url,
    ...cardTextOf(event),
  });
  const qr = await createCheckInQr(url);
  const { subject, text, html } = cardEmail(guest, hostName, eventName, cardLook(getDesign(event.designKey).design, event.cardColourKey).email);

  return sendEmail(
    {
      to: guest.email,
      subject,
      text,
      html,
      attachments: [
        { filename: attachmentName(guest.name), content: Buffer.from(pdf) },
        // Shown inside the email itself, so a guest can hold their phone up at the door.
        { filename: "check-in-qr.png", content: qr, contentType: "image/png", contentId: QR_CONTENT_ID },
      ],
    },
    `access-card/${guest.id}`,
    { client },
  );
}
