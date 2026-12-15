// Rules for an event's address, shared by creating events (lib/data/events.ts)
// and by the usernames of an event's staff (lib/validation/account.ts). Safe to
// import from client components.

/** Lowercase letters and digits, in groups joined by single hyphens. */
export const EVENT_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const EVENT_SLUG_MAX = 60;

/**
 * Addresses no event can have, because they are (or sit beside) real paths:
 * /admin/login and the admin pages that used to live directly under /admin, and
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
