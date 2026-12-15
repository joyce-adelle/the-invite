// The statuses an event can have, and reading one from what a person typed.
// Safe to import from scripts and client code.

export const EVENT_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type EventStatusName = (typeof EVENT_STATUSES)[number];

/** "published", "Published" and "PUBLISHED" all mean PUBLISHED; anything else is not a status. */
export function parseStatus(value: unknown): EventStatusName | null {
  const upper = typeof value === "string" ? value.trim().toUpperCase() : "";
  return (EVENT_STATUSES as readonly string[]).includes(upper) ? (upper as EventStatusName) : null;
}
