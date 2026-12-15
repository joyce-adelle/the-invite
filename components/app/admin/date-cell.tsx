"use client";

import { useEvent } from "@/components/app/event-context";
import { formatDate } from "@/lib/format-date";

/** A date (and with `time`, the time too) in the event's time zone. Only for pages inside an event. */
export function DateCell({ value, time = false }: { value: Date | null; time?: boolean }) {
  const { timeZone } = useEvent();
  if (!value) return <span className="text-muted-foreground">—</span>;
  return <time dateTime={value.toISOString()}>{formatDate(value, timeZone, time)}</time>;
}
