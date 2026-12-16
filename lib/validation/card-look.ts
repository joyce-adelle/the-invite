import type { CardDesign } from "@/config/designs/types";
import { oneLine } from "@/lib/validation/event";

// What an owner may change on their card (docs/plans/stage-5-organisers.md, 5b):
// the front's lines and a palette colour, as far as the event's design offers
// them. Checked against that design. Safe to import from client components.

export type CardLook = { cardLine1: string | null; cardLine2: string | null; cardColourKey: string | null };
export type CardLookField = keyof CardLook;

/** Tidies and checks what was sent; anything the design doesn't offer is cleared. */
export function parseCardLook(
  design: CardDesign,
  raw: unknown,
): { success: true; data: CardLook } | { success: false; fieldErrors: Partial<Record<CardLookField, string>> } {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fieldErrors: Partial<Record<CardLookField, string>> = {};
  const data: CardLook = { cardLine1: null, cardLine2: null, cardColourKey: null };

  for (const line of design.front?.lines ?? []) {
    const field = line.key === "line1" ? "cardLine1" : "cardLine2";
    const value = input[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") {
      fieldErrors[field] = "Please enter some text, or leave it empty.";
      continue;
    }
    const text = oneLine(value);
    if (Array.from(text).length > line.max) fieldErrors[field] = `That's too long: at most ${line.max} characters.`;
    else data[field] = text || null;
  }

  const colour = input.cardColourKey;
  const palette = design.palette ?? [];
  if (colour !== undefined && colour !== null && colour !== "" && palette.length > 0) {
    if (typeof colour === "string" && palette.some((c) => c.key === colour)) data.cardColourKey = colour;
    else fieldErrors.cardColourKey = "Please choose one of the colours shown.";
  }

  return Object.keys(fieldErrors).length > 0 ? { success: false, fieldErrors } : { success: true, data };
}

export const PUBLISH_NOTE_MAX = 500;
