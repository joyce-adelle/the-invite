import { classicFloral } from "./designs/classic-floral";
import { plain } from "./designs/plain";
import type { CardDesign, EmailTheme, FrontLine } from "./designs/types";

// The library of card designs an event can choose from
// (docs/plans/stage-4-designs-library.md). A design is made by the platform's
// own people: a config object under config/designs/ and a template PDF under
// template/designs/<key>/. To add one, add it here; nothing else changes.

export type DesignEntry = {
  /** Stored on the event (`designKey`). Never changes once an event may use it. */
  key: string;
  /** What owners see in the chooser. */
  name: string;
  description: string;
  design: CardDesign;
};

/** Design #1, event #1's card: the default for every event, and what an unknown key falls back to. */
export const DEFAULT_DESIGN_KEY = "classic-floral";

export const DESIGNS: readonly DesignEntry[] = [
  {
    key: DEFAULT_DESIGN_KEY,
    name: "Classic floral",
    description: "Soft watercolour flowers and deep red lettering, as printed for the first event.",
    design: classicFloral,
  },
  {
    key: "plain",
    name: "Plain",
    description: "Cream paper with a frame, in a colour you choose, and your own words on the front.",
    design: plain,
  },
];

export const isDesignKey = (key: unknown): key is string => typeof key === "string" && DESIGNS.some((d) => d.key === key);

/**
 * The design for a key. An unknown or missing key (say a design taken out of
 * the code later) gives the default, so a card can always be made.
 */
export function getDesign(key: string | null | undefined): DesignEntry {
  return DESIGNS.find((d) => d.key === key) ?? DESIGNS.find((d) => d.key === DEFAULT_DESIGN_KEY)!;
}

/**
 * The colours an event's card and email wear: the palette colour it chose, or
 * the design's first one when the key is missing or no longer in the palette, or
 * the design's own colours when it has no palette.
 */
export function cardLook(design: CardDesign, colourKey: string | null | undefined): { color: string; email: EmailTheme; colourKey: string | null } {
  const palette = design.palette ?? [];
  const chosen = palette.find((c) => c.key === colourKey) ?? palette[0];
  return chosen ? { color: chosen.color, email: chosen.email, colourKey: chosen.key } : { color: design.color, email: design.email, colourKey: null };
}

/** What a front line says: what the owner wrote, or the line's default (the event's name, or fixed words). */
export function frontLineText(line: FrontLine, written: string | null | undefined, eventName: string): string {
  // Invisible characters alone count as nothing written, so the default is used.
  const own = (written ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  const text = own || (line.default === "EVENT_NAME" ? eventName : line.default);
  return line.uppercase ? text.toLocaleUpperCase("en") : text;
}
