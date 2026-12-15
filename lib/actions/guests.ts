"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireEventWrite } from "@/lib/session";
import { isGuestError } from "@/lib/data/errors";
import { GuestStatus } from "@/types/guest";
import { cancelGuest, createGuest, rejectGuest, updateGuestDetails } from "@/lib/data/guests";
import { getHost } from "@/lib/data/hosts";
import { resolveSupportRequest } from "@/lib/data/support";
import { deliveryMessage, resendMessage } from "@/lib/delivery-messages";
import type { Event } from "@/lib/generated/prisma/client";
import { approveInvitation, moveInvitationTable, resendAccessCard } from "@/lib/invitations";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { parseInvitationRequest, type InvitationRequestFieldErrors } from "@/lib/validation/invitation";

// Every manager mutation goes through here. Server actions are public POST
// endpoints, so each one checks the session itself and validates its input.
// Each takes the address of the event it is for as its first argument; that
// only says WHICH event, and every action then checks the signed-in person is
// a manager of it and that the event is one that can be changed (an ended event
// is read-only, even for its owner) before touching anything.

/** `notice` marks a success that didn't do the whole job, so the UI shouldn't celebrate it. */
export type ManageActionResult =
  | { ok: true; message: string; notice?: boolean }
  | { ok: false; message: string; fieldErrors?: InvitationRequestFieldErrors };

const guestIdSchema = z.uuid();
const tableNumberSchema = z.number().int().positive();

const NOT_FOUND = "That guest could not be found.";
const SUPPORT_NOT_FOUND = "That help request could not be found.";
const UNKNOWN_HOST = "Choose which host this guest is invited by.";
const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

type Outcome = string | { message: string; notice: true } | { ok: false; message: string };

/** The event a manager may change, or the reason they can't (shown as a failed result). */
async function gate(slug: unknown): Promise<{ event: Event } | { refused: ManageActionResult }> {
  const result = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.MANAGER);
  return "refused" in result
    ? { refused: { ok: false, message: result.refused } }
    : { event: result.access.event };
}

/** Runs a change, refreshes the dashboard and turns the outcome (or an expected failure) into a result. */
async function settle(event: Event, operation: () => Promise<Outcome>): Promise<ManageActionResult> {
  try {
    const outcome = await operation();
    revalidatePath(routes.manage(event.slug));
    if (typeof outcome === "string") return { ok: true, message: outcome };
    return "ok" in outcome ? outcome : { ok: true, ...outcome };
  } catch (error) {
    // Refresh either way: a failure often means the list was out of date.
    revalidatePath(routes.manage(event.slug));
    if (isGuestError(error)) {
      if (error.code === "GUEST_NOT_FOUND") return { ok: false, message: NOT_FOUND };
      if (error.code === "UNKNOWN_HOST") return { ok: false, message: UNKNOWN_HOST };
      return { ok: false, message: error.message };
    }
    console.error("Manager action failed", error);
    return { ok: false, message: GENERIC_ERROR };
  }
}

async function run(
  slug: unknown,
  id: unknown,
  operation: (id: string, event: Event) => Promise<Outcome>,
): Promise<ManageActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;

  const parsed = guestIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: NOT_FOUND };

  return settle(checked.event, () => operation(parsed.data, checked.event));
}

/**
 * Adds a guest on a manager's behalf, as a PENDING request. Unlike the public
 * form, a name that is already taken is allowed: two guests can share a name.
 * It takes no capacity until the guest is approved.
 */
export async function createGuestAction(
  slug: string,
  input: {
    name: string;
    email: string;
    hostId: string;
  },
): Promise<ManageActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;

  const parsed = parseInvitationRequest({ name: input?.name, email: input?.email });
  if (!parsed.success) {
    return { ok: false, message: "Please check the highlighted fields.", fieldErrors: parsed.fieldErrors };
  }
  const hostId = typeof input?.hostId === "string" && input.hostId.length <= 64 ? input.hostId : "";
  if (!hostId) return { ok: false, message: UNKNOWN_HOST };

  return settle(checked.event, async () => {
    const guest = await createGuest(checked.event.id, { ...parsed.data, invitedBy: hostId, createdByManager: true });
    return `${guest.name} was added as a pending request. Approve them from the list when you're ready. ${
      checked.event.emailEnabled
        ? "Their access card isn't emailed automatically: download it or send it yourself."
        : "Their access card isn't emailed: download it and share it."
    }`;
  });
}

/**
 * Corrects a guest's name, email or host, whatever their status. Moving an
 * approved guest to another host seats them there (or fails with the reason).
 * Either way the card they hold no longer matches, so the result says to send
 * it again.
 */
export async function updateGuestAction(
  slug: string,
  id: string,
  input: { name: string; email: string; hostId?: string },
): Promise<ManageActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;

  const parsed = parseInvitationRequest({ name: input?.name, email: input?.email });
  if (!parsed.success) {
    return { ok: false, message: "Please check the highlighted fields.", fieldErrors: parsed.fieldErrors };
  }
  const hostId = input?.hostId;
  if (hostId !== undefined && (typeof hostId !== "string" || !hostId || hostId.length > 64)) {
    return { ok: false, message: UNKNOWN_HOST };
  }

  return run(slug, id, async (guestId, event) => {
    const { guest, changed } = await updateGuestDetails(event.id, guestId, { ...parsed.data, invitedBy: hostId });
    if (!changed.name && !changed.email && !changed.host) return `No changes to save for ${guest.name}.`;

    const host = changed.host ? await getHost(event.id, guest.invitedBy) : null;
    const moved = host
      ? guest.status === GuestStatus.APPROVED
        ? ` They now belong to ${host.name} and are seated at table ${guest.tableNumber}.`
        : ` They now belong to ${host.name}.`
      : "";
    if (guest.status === GuestStatus.APPROVED) {
      const emailed = event.emailEnabled && !guest.createdByManager;
      return {
        message: `${guest.name}'s details were updated.${moved} ${emailed ? "The card they were sent" : "Any card you downloaded or sent"} has the old details, so ${emailed ? "use “Send access card” to email them a new one" : "download a new one"}.`,
        notice: true,
      };
    }
    return `${guest.name}'s details were updated.${moved}`;
  });
}

export async function approveGuestAction(slug: string, id: string): Promise<ManageActionResult> {
  return run(slug, id, async (guestId, event) => {
    const { guest, delivery } = await approveInvitation(event.id, guestId);
    return deliveryMessage(
      `${guest.name} approved and seated at table ${guest.tableNumber}`,
      delivery,
      guest.email,
    );
  });
}

export async function rejectGuestAction(slug: string, id: string): Promise<ManageActionResult> {
  return run(slug, id, async (guestId, event) => {
    const guest = await rejectGuest(event.id, guestId);
    return `${guest.name}'s request was rejected. No email was sent.`;
  });
}

export async function cancelGuestAction(slug: string, id: string): Promise<ManageActionResult> {
  return run(slug, id, async (guestId, event) => {
    const guest = await cancelGuest(event.id, guestId);
    return `${guest.name}'s invitation was cancelled.`;
  });
}

export async function changeGuestTableAction(
  slug: string,
  id: string,
  tableNumber: number,
): Promise<ManageActionResult> {
  const table = tableNumberSchema.safeParse(tableNumber);
  if (!table.success) {
    const checked = await gate(slug);
    return "refused" in checked ? checked.refused : { ok: false, message: "Choose a valid table." };
  }
  return run(slug, id, async (guestId, event) => {
    const { guest, delivery } = await moveInvitationTable(event.id, guestId, table.data);
    if (!delivery) return `${guest.name} is already at table ${guest.tableNumber}.`;
    return deliveryMessage(`${guest.name} moved to table ${guest.tableNumber}`, delivery, guest.email);
  });
}

/** Sends an approved guest their access card, including when it was sent before. */
export async function resendAccessCardAction(slug: string, id: string): Promise<ManageActionResult> {
  return run(slug, id, async (guestId, event) => {
    const { guest, delivery } = await resendAccessCard(event.id, guestId);
    const result = resendMessage(guest, delivery);
    // A failed email changes nothing else, so it is a plain failure.
    return result.ok ? result.message : result;
  });
}

/** Marks a help request resolved. Resolving one that is already resolved succeeds quietly. */
export async function resolveSupportRequestAction(slug: string, id: string): Promise<ManageActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;

  const parsed = guestIdSchema.safeParse(id);
  if (!parsed.success) return { ok: false, message: SUPPORT_NOT_FOUND };

  try {
    const request = await resolveSupportRequest(checked.event.id, parsed.data);
    // The header's notification count lives in the layout, so refresh from there down.
    revalidatePath(routes.manage(checked.event.slug), "layout");
    if (!request) return { ok: false, message: SUPPORT_NOT_FOUND };
    return { ok: true, message: `Request from ${request.name} marked as resolved.` };
  } catch (error) {
    console.error("Resolving support request failed", error);
    return { ok: false, message: GENERIC_ERROR };
  }
}
