"use server";

import type { CheckInActionResult } from "@/types/check-in";
import { checkInGuest } from "@/lib/data/check-in";
import { getEventOfCheckInToken } from "@/lib/data/events";
import { eventAllowsWrites, eventNotEditableReason } from "@/lib/event-access";
import { getAccessIn } from "@/lib/admin-session";
import { isCheckInToken } from "@/lib/check-in/check-in-path";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { revalidatePath } from "next/cache";

/**
 * Lets the guest behind a QR code in. This is a public POST endpoint, so it
 * proves who is asking itself: a valid token alone authorizes nothing. The
 * code says which event the guest belongs to, and the person must work at THAT
 * event (any role there), with an active account (a disabled account has no
 * session left, and is refused even if it had one). The event must still be
 * live: nobody is let in to one that has ended. The user recorded as having
 * checked the guest in is the one in the verified session, never anything the
 * browser sends, and the guest's status and any earlier check-in are decided by
 * the database (lib/data/check-in.ts). A code of another event, and one that
 * isn't a guest's, are refused alike ("unauthorized").
 */
export async function confirmCheckInAction(token: string): Promise<CheckInActionResult> {
  if (!isCheckInToken(token)) return { outcome: "not-found" };

  const event = await getEventOfCheckInToken(token);
  const access = event ? await getAccessIn(event, EVENT_ROLE.CHECK_IN) : null;
  if (!access) return { outcome: "unauthorized" };
  if (!eventAllowsWrites(access.event, access.user)) return { outcome: "error", message: eventNotEditableReason(access.event) };

  try {
    const result = await checkInGuest(access.event.id, token, access.user.id);
    // The dashboard's attendance numbers and list changed.
    if (result.outcome === "checked-in") revalidatePath(routes.admin(access.event.slug));
    return result;
  } catch (error) {
    // Name only: a database error's message can quote the token it was given.
    console.error("Check-in failed", error instanceof Error ? error.name : "unknown error");
    return { outcome: "error", message: "We couldn't record the check-in. Nothing was saved, so please try again." };
  }
}
