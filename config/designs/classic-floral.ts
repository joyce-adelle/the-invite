// Design: "Classic floral", the card event #1 always had (design #1 of the
// library, config/designs.ts). An event's own details (name, time zone, venue,
// colour of the day) are on the event, in the database.

// --- Access card ---
//
// ONE template serves the whole event (not one per host or table). Page 1 is
// kept exactly as it is. Page 2 is a background to which the host's name, the
// guest's name and the table are added (lib/access-card.ts); the source PDF is
// never modified.
//
// Positions are in points from the top-left corner of the visible card
// (242.88 × 153 pt); `baseline` is where the text sits, not its top. Every label
// keeps its distance to its answer, and the gap between one answer and the next
// label is the same all the way down. The example is a reference only and isn't
// used at runtime.

// Careful: "Plain" (plain.ts) takes this layout as its own and changes only the
// template and colour, so a change to a position, size or font here changes Plain
// too. This is also event #1's real card: its output must not change.

import type { CardDesign } from "./types";

export const classicFloral: CardDesign = {
  /** The single production template: two pages, page 2 is the overlay target. */
  templatePath: "template/designs/classic-floral/template.pdf",
  overlayPageIndex: 1,
  /**
   * The card font is Noto Sans Bold.
   * Yorùbá letters such as ẹ, ọ and ṣ. This is a Latin subset of the font, see
   * template/fonts/README.md. To change it, put a TrueType file in
   * template/fonts and point this at it.
   */
  fontPath: "template/fonts/NotoSans-Bold-Latin.ttf",
  color: "#660033",

  /**
   * The guest's own name, first on the card. The template has no place for it,
   * so it takes the top slot (the example card's "Guest Type" slot) and the
   * other fields sit one slot lower. Two lines fit before the next label; the
   * first moves up a little to make room.
   */
  guestName: {
    x: 16.05,
    baseline: 28.51,
    size: 8.44,
    maxWidth: 120,
    minSize: 6.6,
    twoLines: { baseline: 27.2, lineHeight: 7.6 },
  },

  /** The host's name, under the "Guest Type" label (the example shows "ADELUSI FAMILY"). */
  hostName: {
    x: 16.05,
    baseline: 51.76,
    size: 8.44,
    maxWidth: 120,
    minSize: 6.6,
    twoLines: { baseline: 50.45, lineHeight: 7.6 },
  },

  /**
   * The check-in QR code, in the bottom-right corner of page 2. `size` is the
   * whole square, white quiet zone included, so the code needs nothing more
   * around it. `right` and `bottom` are its distance from those edges of the
   * visible card. It sits clear of the text on its left; the flowers behind it
   * are covered by its white square, which is what keeps it scannable.
   */
  qr: { size: 56, right: 6, bottom: 6 },

  /** Printed as "TABLE 7", using the guest's actual table number. */
  tableNumber: { x: 16.05, baseline: 75.69, size: 7.98, prefix: "TABLE" },

  /**
   * Where the event is held: up to two lines, from the event's `venue`. The QR
   * code starts at x = 181, so text stops at x = 172.
   */
  venue: {
    label: { text: "Location", x: 16.05, baseline: 89.75, size: 5.65 },
    x: 16.05,
    size: 7.98,
    minSize: 6.4,
    maxWidth: 156,
    baselines: [100.73, 111.37],
  },

  /** One line, from the event's `colourOfTheDay`. */
  colourOfTheDay: {
    label: { text: "Colour of the day", x: 16.79, baseline: 125.43, size: 5.91 },
    x: 16.05,
    size: 7.45,
    minSize: 5.8,
    maxWidth: 156,
    baselines: [136.0],
  },

  /** Fixed texts, the same on every event's card */
  staticText: [
    { text: "Guest Name", x: 16.05, baseline: 19.32, size: 4.47 },
    { text: "Guest Type", x: 16.05, baseline: 42.57, size: 4.47 },
    { text: "Table No.", x: 16.79, baseline: 65.82, size: 4.96 },
    { text: "THIS CARD ADMITS ONE", x: 86.93, baseline: 146.08, size: 4.99 },
  ],

  /** The email's colours: exactly what event #1's emails always had. */
  email: {
    primary: "#660033",
    onPrimary: "#e3c981",
    accent: "#c29b40",
    page: "#f4ede4",
    panel: "#fbf6e9",
    line: "#e6d6a8",
    label: "#8a7a60",
    ink: "#2a1a20",
    body: "#4a3a40",
    muted: "#6b5e63",
  },
};
