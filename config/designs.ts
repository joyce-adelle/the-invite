import { classicFloral } from "./designs/classic-floral";
import { plain } from "./designs/plain";
import type { CardDesign } from "./designs/types";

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
    description: "A green frame on cream paper, with no artwork.",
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
