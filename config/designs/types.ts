// What a card design is made of (see docs/plans/stage-4-designs-library.md).
// Positions are in points from the top-left corner of the visible card
// (242.88 × 153 pt for the designs so far); `baseline` is where the text sits,
// not its top.

/** A line of fixed text, set in the card font and colour. */
export type CardLabel = {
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
export type NameField = {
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
export type TextBlock = {
  label: CardLabel;
  x: number;
  size: number;
  minSize: number;
  maxWidth: number;
  /** One per line the block may use, top to bottom. */
  baselines: number[];
};

/**
 * The colours of the card email, so it matches the card (hex, "#rrggbb"). Email
 * clients ignore most modern CSS, so each is used inline.
 */
export type EmailTheme = {
  /**
   * The header band, and the greeting, the details' values and the sign-off. It
   * must be dark enough for white text: the event's name on the header is white.
   */
  primary: string;
  /** The small caps line on the header band ("Your access card"). Light, on `primary`. */
  onPrimary: string;
  /** The short rule under the event's name in the header. */
  accent: string;
  /** Behind the whole email. */
  page: string;
  /** Behind the table and host details. */
  panel: string;
  /** Lines around the panel and the QR code. */
  line: string;
  /** The small labels in the details panel. */
  label: string;
  /** Body text, then secondary text, then the quietest notes. */
  ink: string;
  body: string;
  muted: string;
};

/**
 * A line on the front of the card (page 1) that the owner may change, centred.
 * It is set on one line, smaller down to `oneLineMinSize`; then on the two
 * `twoLines` baselines, smaller down to `minSize`; only then cut short with "…".
 */
export type FrontLine = {
  key: "line1" | "line2";
  /** What the owner sees in the wizard. */
  label: string;
  /** The most characters the owner may type. At most 60 (the database's limit). */
  max: number;
  /** The text while the owner has typed nothing: fixed words, or the event's name. */
  default: string | "EVENT_NAME";
  /** Printed in capitals, like the rest of the card's values. */
  uppercase: boolean;
  baseline: number;
  size: number;
  oneLineMinSize: number;
  twoLines?: [number, number];
  minSize: number;
  maxWidth: number;
};

/** Fixed words on the front, centred. */
export type FrontText = { text: string; baseline: number; size: number };

/** A colour the owner may choose: the card's text and frame, and the email's theme. */
export type PaletteColour = { key: string; name: string; color: string; email: EmailTheme };

/** The guest's, host's and event's text, the QR code and the fixed labels, placed on a two-page template. */
export type CardDesign = {
  /** The template PDF: two pages, and `overlayPageIndex` is the page the card's text is printed on. */
  templatePath: string;
  overlayPageIndex: number;
  /** A TrueType file. It must hold every letter the card prints (Yorùbá included). */
  fontPath: string;
  /** The text colour, as "#rrggbb". */
  color: string;
  guestName: NameField;
  hostName: NameField;
  /** The check-in QR code: `size` is the whole square, quiet zone included; `right` and `bottom` are its distance from those edges. */
  qr: { size: number; right: number; bottom: number };
  /** Printed as "TABLE 7". */
  tableNumber: { x: number; baseline: number; size: number; prefix: string };
  venue: TextBlock;
  colourOfTheDay: TextBlock;
  /** Fixed texts, the same on every card of the design. */
  staticText: CardLabel[];
  /** The email that carries the card wears these colours. */
  email: EmailTheme;
  /** What the owner may write on the front (page 1), with its fixed words and a short rule. Without it, page 1 is the template's own. */
  front?: { lines: FrontLine[]; fixed: FrontText[]; rule?: { baseline: number; width: number } };
  /** Colours the owner may choose; the first is the default. Without it, `color` and `email` are the design's only look. */
  palette?: PaletteColour[];
  /** The colour of the card's paper, for pictures of it (the wizard's preview of the front). */
  paper?: string;
  /** A border drawn on both pages in the chosen colour, `inset` points from the edge. */
  frame?: { inset: number; width: number };
};
