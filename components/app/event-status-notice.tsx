import { CalendarCheck, PencilLine } from "lucide-react";

import type { ClientEvent } from "@/lib/client-event";

/**
 * A line at the top of an event's admin and door pages when it isn't live, so
 * nothing looks changeable and then fails: an ended event is read-only for
 * everyone, and a draft can't be changed (or seen by guests) until it is
 * published. Nothing for a live event.
 */
export function EventStatusNotice({ status, canWrite }: { status: ClientEvent["status"]; canWrite: boolean }) {
  if (status === "PUBLISHED") return null;
  const ended = status === "ARCHIVED";
  const Icon = ended ? CalendarCheck : PencilLine;
  return (
    <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-gold/40 bg-secondary/60 px-4 py-3 text-sm">
      <Icon className="mt-0.5 size-4 shrink-0 text-olive" aria-hidden />
      <p className="text-pretty">
        {ended ? (
          <>
            <span className="font-medium">This event has ended.</span> Everything here is read-only: you can look at guests, cards and
            progress, but nothing can be changed.
          </>
        ) : canWrite ? (
          <>
            <span className="font-medium">This event is a draft.</span> Guests can&apos;t see it yet. You can set it up as the platform
            administrator; staff can&apos;t change anything until it is published.
          </>
        ) : (
          <>
            <span className="font-medium">This event isn&apos;t open yet.</span> Guests can&apos;t see it, and nothing can be changed
            until it is published.
          </>
        )}
      </p>
    </div>
  );
}
