import Link from "next/link";
import { CalendarCheck, PencilLine } from "lucide-react";

import type { ClientEvent } from "@/lib/client-event";

/**
 * A line at the top of an event's manage and door pages when it isn't live, so
 * nothing looks changeable and then fails: an ended event is read-only for
 * everyone, and a draft is being set up where guests can't see it yet. Nothing
 * for a live event.
 */
export function EventStatusNotice({
  status,
  canWrite,
  owner,
}: {
  status: ClientEvent["status"];
  canWrite: boolean;
  /** For the event's owner: where to carry on setting up, and where the request to publish stands. */
  owner?: { setupHref: string; waiting: boolean; note: string | null };
}) {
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
        ) : owner ? (
          <>
            <span className="font-medium">
              {owner.waiting ? "Waiting for approval." : owner.note ? "Not published yet." : "This event is a draft."}
            </span>{" "}
            {owner.waiting
              ? "Guests can see it once we've had a look and published it."
              : owner.note ?? "Guests can't see it yet."}{" "}
            <Link href={owner.setupHref} className="font-medium text-primary underline underline-offset-2">
              {owner.waiting ? "See your setup" : "Carry on setting up"}
            </Link>
          </>
        ) : canWrite ? (
          <>
            <span className="font-medium">This event is a draft.</span> Guests can&apos;t see it yet: set it up here, and it opens to them
            when it is published.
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
