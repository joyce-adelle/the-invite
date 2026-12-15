import { z } from "zod";

import { createGuestAccessCard } from "@/lib/access-card";
import { cardFiles } from "@/lib/card-archive";
import { getGuestsWithCards } from "@/lib/data/guests";
import { getHostName } from "@/lib/data/hosts";
import { EVENT_ROLE } from "@/lib/roles";
import { getEventAccess } from "@/lib/session";
import { safeFileName, zipStream } from "@/lib/zip";

const hostIdSchema = z.string().min(1).max(64);

function problem(status: number, message: string) {
  return Response.json({ message }, { status });
}

/**
 * Every approved guest's access card in one ZIP, for an event that doesn't
 * email them (or any manager who wants them all). `?host=<id>` limits it to one
 * host. A read, so it works for an event that has ended too. Anyone who isn't a
 * manager of this event gets the same answer whether or not the event exists.
 *
 * Streamed: each card is made, written and let go, so a big event never holds
 * hundreds of PDFs in memory. A card that can't be made is left out and listed
 * in a note inside the ZIP, instead of failing the whole download; if none can
 * be made, the download fails.
 */
export async function GET(request: Request, { params }: RouteContext<"/manage/[slug]/cards">) {
  const { slug } = await params;
  // Route handlers aren't covered by the page checks, so verify the session here.
  const access = await getEventAccess(slug, EVENT_ROLE.MANAGER);
  if (!access) return problem(401, "Please sign in again.");
  const { event } = access;

  let hostId: string | undefined;
  const hostParam = new URL(request.url).searchParams.get("host");
  if (hostParam !== null) {
    const parsed = hostIdSchema.safeParse(hostParam);
    // A host of another event is "not found", exactly like one that doesn't exist.
    if (!parsed.success || !(await getHostName(event.id, parsed.data))) return problem(404, "That host could not be found.");
    hostId = parsed.data;
  }

  const guests = await getGuestsWithCards(event.id, hostId);
  if (guests.length === 0) return problem(404, "No approved guests have an access card yet.");

  // Make the first card before answering: if that fails, everything would, and the manager
  // should get an error now rather than a ZIP with only a note in it.
  let first: Uint8Array;
  try {
    first = await createGuestAccessCard(guests[0], event);
  } catch (error) {
    console.error("Generating the first access card failed", error instanceof Error ? error.name : "unknown error");
    return problem(500, "We couldn't make the cards just now. Please try again in a moment.");
  }
  const makeCard: Parameters<typeof cardFiles>[2] = (guest, details) =>
    guest === guests[0] ? Promise.resolve(first) : createGuestAccessCard(guest, details);

  const file = `${safeFileName(event.slug)}-cards${hostId ? `-${safeFileName(hostId)}` : ""}.zip`;
  return new Response(zipStream(cardFiles(guests, event, makeCard)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
