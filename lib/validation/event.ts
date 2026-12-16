// Rules for an event's address, shared by creating events (lib/data/events.ts)
// and by the usernames of an event's staff (lib/validation/account.ts). Safe to
// import from client components.

import { z } from "zod";

/** Lowercase letters and digits, in groups joined by single hyphens. */
export const EVENT_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const EVENT_SLUG_MAX = 60;

/**
 * Addresses no event can have, because they are (or sit beside) real paths:
 * /login and the admin pages that used to live directly under /admin, and
 * the first segments of the app's own routes. Also enforced by the database
 * (events_slug_not_reserved).
 */
export const RESERVED_EVENT_SLUGS = [
  "login",
  "hosts",
  "accounts",
  "support",
  "guests",
  "new",
  "api",
  "admin",
  "e",
  "check-in",
  "invite",
  "event",
  "printed",
  "progress",
] as const;

export function isReservedEventSlug(value: string): boolean {
  return (RESERVED_EVENT_SLUGS as readonly string[]).includes(value);
}

/** Well formed, and not reserved: an address an event can have. */
export function isEventSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= EVENT_SLUG_MAX &&
    EVENT_SLUG_PATTERN.test(value) &&
    !isReservedEventSlug(value)
  );
}

/** Letters that don't come apart into a plain letter and a mark. */
const LETTERS: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ı: "i", đ: "d", ð: "d", ł: "l", þ: "th", ħ: "h" };

/** Room left after a "-2" … "-99" added to make an address unique. */
const SLUG_BASE_MAX = EVENT_SLUG_MAX - 3;

/**
 * The address an event gets from its name ("Ada & Tunde's Wedding" →
 * "ada-tundes-wedding"): accents and marks dropped (Ọlá → ola), anything else
 * that isn't a letter or digit becomes a hyphen, and a long name is cut at a
 * word. A name with nothing usable becomes "my-event", and a reserved word gets
 * "my-" in front ("my-login"). Never changes once the event exists.
 */
export function slugFromName(name: string): string {
  const words = Array.from(name.toLowerCase(), (char) => LETTERS[char] ?? char)
    .join("")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let slug = words;
  if (slug.length > SLUG_BASE_MAX) {
    slug = slug.slice(0, SLUG_BASE_MAX);
    const cut = slug.lastIndexOf("-");
    slug = (cut > 10 ? slug.slice(0, cut) : slug).replace(/-+$/, "");
  }
  if (!slug) return "my-event";
  return isReservedEventSlug(slug) ? `my-${slug}` : slug;
}

/** The address to try for the n-th event with this name: the name's own, then "-2", "-3"… */
export function nthSlug(base: string, n: number): string {
  return n <= 1 ? base : `${base}-${n}`;
}

// --- An event's details, as an owner edits them ---

export const EVENT_NAME_MAX = 80;
export const EVENT_VENUE_MAX = 120;
export const EVENT_COLOUR_MAX = 60;

// Control, zero-width and direction-override characters used to disguise text.
const UNWANTED = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** One line of plain text: composed form, no control characters, single spaces, no outer whitespace. */
export function oneLine(value: string): string {
  return value.normalize("NFC").replace(UNWANTED, " ").replace(/\s+/g, " ").trim();
}

const required = (what: string, max: number) =>
  z
    .string()
    .transform(oneLine)
    .pipe(z.string().min(1, `Please enter ${what}.`).max(max, `That's too long: at most ${max} characters.`));

/** Optional text: empty becomes null, which the card reads as "leave this off". */
const optional = (max: number) =>
  z
    .string()
    .transform(oneLine)
    .pipe(z.string().max(max, `That's too long: at most ${max} characters.`))
    .transform((value) => (value === "" ? null : value));

// The zones the form offers (plus UTC). Anything else the browser can parse, such as
// "+01:00", "EST" or "africa/lagos", has no region or daylight saving, so isn't accepted.
const KNOWN_TIME_ZONES = new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);

const timeZone = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().refine((value) => KNOWN_TIME_ZONES.has(value), "That isn't a time zone. Choose one from the list."));

/**
 * What an owner may change about their event, checked both in the form (for
 * instant feedback) and in the server action (the check that counts). The
 * address, status, email switch and table counts aren't here: they aren't an
 * owner's to change.
 */
export const eventDetailsSchema = z.object({
  name: required("the event's name", EVENT_NAME_MAX),
  timeZone,
  venue: optional(EVENT_VENUE_MAX),
  colourOfTheDay: optional(EVENT_COLOUR_MAX),
});

export type EventDetails = z.output<typeof eventDetailsSchema>;
