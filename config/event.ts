// The access card's design. An event's own details (name, time zone, venue,
// colour of the day, whether cards are emailed) are on the event itself, in the
// database (prisma/schema.prisma, lib/data/events.ts). This is still ONE design
// for every event: it becomes a library of designs in a later stage.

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

/** A line of fixed text, set in the card font and colour. */
type CardLabel = {
  text: string;
  x: number;
  baseline: number;
  /** Font size in points. */
  size: number;
};

/**
 * A name set in its own area. A name that is too wide shrinks to fit one line,
 * down to `minSize`. Below that it goes on two lines of that size, and only if
 * it still doesn't fit is the end of the second line shortened with "…".
 */
type NameField = {
  x: number;
  baseline: number;
  size: number;
  /** Names stay inside this width, clear of the flowers on the right. */
  maxWidth: number;
  minSize: number;
  /** Where the two lines go, when the name needs both. */
  twoLines: { baseline: number; lineHeight: number };
};

/**
 * An event's own text, set in a block under its label. It stays inside
 * `maxWidth` (clear of the QR code): one line at full size if it fits, then as
 * many lines as there are `baselines` at full size, then smaller down to
 * `minSize`, and only then is the end cut short with "…". When the event has no
 * text for it, the label is left off too.
 */
type TextBlock = {
  label: CardLabel;
  x: number;
  size: number;
  minSize: number;
  maxWidth: number;
  /** One per line the block may use, top to bottom. */
  baselines: number[];
};

export const accessCard = {
  /** The single production template: two pages, page 2 is the overlay target. */
  templatePath: "template/access-card-template.pdf",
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
  } satisfies NameField,

  /** The host's name, under the "Guest Type" label (the example shows "ADELUSI FAMILY"). */
  hostName: {
    x: 16.05,
    baseline: 51.76,
    size: 8.44,
    maxWidth: 120,
    minSize: 6.6,
    twoLines: { baseline: 50.45, lineHeight: 7.6 },
  } satisfies NameField,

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
  } satisfies TextBlock,

  /** One line, from the event's `colourOfTheDay`. */
  colourOfTheDay: {
    label: { text: "Colour of the day", x: 16.79, baseline: 125.43, size: 5.91 },
    x: 16.05,
    size: 7.45,
    minSize: 5.8,
    maxWidth: 156,
    baselines: [136.0],
  } satisfies TextBlock,

  /** Fixed texts, the same on every event's card */
  staticText: [
    { text: "Guest Name", x: 16.05, baseline: 19.32, size: 4.47 },
    { text: "Guest Type", x: 16.05, baseline: 42.57, size: 4.47 },
    { text: "Table No.", x: 16.79, baseline: 65.82, size: 4.96 },
    { text: "THIS CARD ADMITS ONE", x: 86.93, baseline: 146.08, size: 4.99 },
  ] satisfies CardLabel[],
} as const;
