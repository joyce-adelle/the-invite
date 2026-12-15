// Rules for an event's address, shared by creating events (lib/data/events.ts)
// and by the usernames of an event's staff (lib/validation/account.ts). Safe to
// import from client components.

/** Lowercase letters and digits, in groups joined by single hyphens. */
export const EVENT_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const EVENT_SLUG_MAX = 60;

export function isEventSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= EVENT_SLUG_MAX && EVENT_SLUG_PATTERN.test(value);
}
