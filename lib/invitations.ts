import "server-only";

import { sendAccessCard } from "@/lib/access-card";
import { GuestError } from "@/lib/data/errors";
import { getEvent } from "@/lib/data/events";
import {
  approveGuest,
  getGuest,
  updateCardStatus,
  updateGuestTable,
} from "@/lib/data/guests";
import { CardStatus, GuestStatus, type Guest } from "@/types/guest";
import { CardDelivery, InvitationResult } from "@/types/invitation";

// Invitation business flows: a seating decision followed by delivering the
// access card. The seating rules themselves (status checks, capacity, table
// allocation, locking) live in lib/data/guests.ts; this layer only decides
// what happens next and records how the delivery went.
//
// Delivery can fail without undoing the decision: an approved guest stays
// approved and a moved guest stays moved, with the card marked FAILED so an
// manager can resend it.
//
// Guests a manager added (`createdByManager`) are not emailed automatically: an
// approval or a table move sends nothing and leaves their card status alone.
// The manager downloads the card, or sends it on purpose with a resend.
//
// An event that doesn't email cards (`Event.emailEnabled` off) sends nothing
// at all, automatically or on purpose: its managers download every card and share
// it however they like, and a resend is refused with the reason.

type SendCard = typeof sendAccessCard;

/**
 * Sends the card, then records SENT or FAILED. The card is never marked SENT
 * before the send has succeeded.
 */
async function deliverAccessCard(guest: Guest, send: SendCard): Promise<InvitationResult> {
  let delivery: CardDelivery;
  try {
    await send(guest);
    delivery = { status: "SENT" };
  } catch (error) {
    console.error(`Sending the access card for guest ${guest.id} failed`, error);
    const message = error instanceof Error && error.message ? error.message : "an unknown error";
    delivery = { status: "FAILED", reason: message.slice(0, 240) };
  }
  const updated = await updateCardStatus(
    guest.eventId,
    guest.id,
    delivery.status === "SENT" ? CardStatus.SENT : CardStatus.FAILED,
  );
  return { guest: updated, delivery };
}

/**
 * A decision's follow-up: emails the card, except for a guest a manager added,
 * and for any guest of an event that doesn't email cards.
 */
async function deliverAutomatically(guest: Guest, send: SendCard): Promise<InvitationResult> {
  if (!(await emailEnabled(guest.eventId))) return { guest, delivery: { status: "NOT_EMAILED", reason: "EMAIL_OFF" } };
  if (guest.createdByManager) return { guest, delivery: { status: "NOT_EMAILED", reason: "MANAGER_ADDED" } };
  return deliverAccessCard(guest, send);
}

/** Whether the event emails cards. An event that can't be found doesn't. */
async function emailEnabled(eventId: string): Promise<boolean> {
  return (await getEvent(eventId))?.emailEnabled ?? false;
}

/**
 * Approves a PENDING guest (table and capacity rules apply, see approveGuest),
 * then emails their card (unless a manager added them). If the approval is
 * refused nothing is sent.
 */
export async function approveInvitation(
  eventId: string,
  id: string,
  send: SendCard = sendAccessCard,
): Promise<InvitationResult> {
  return deliverAutomatically(await approveGuest(eventId, id), send);
}

/**
 * Moves an approved guest to another table, then emails them a new card for
 * it (unless a manager added them). Returns `delivery: null` when they were already at that table, in which
 * case nothing changed and nothing is sent.
 */
export async function moveInvitationTable(
  eventId: string,
  id: string,
  tableNumber: number,
  send: SendCard = sendAccessCard,
): Promise<{ guest: Guest; delivery: CardDelivery | null }> {
  const { guest, moved } = await updateGuestTable(eventId, id, tableNumber);
  if (!moved) return { guest, delivery: null };
  return deliverAutomatically(guest, send);
}

/** Sends an approved guest their card again, including when it was sent before. */
export async function resendAccessCard(
  eventId: string,
  id: string,
  send: SendCard = sendAccessCard,
): Promise<InvitationResult> {
  const guest = await getGuest(eventId, id);
  if (!guest) throw new GuestError("GUEST_NOT_FOUND", `No guest with id ${id}.`);
  if (guest.status !== GuestStatus.APPROVED) {
    throw new GuestError("INVALID_STATUS", "Only approved guests have an access card.");
  }
  if (!(await emailEnabled(eventId))) {
    throw new GuestError("EMAIL_OFF", "This event doesn't email access cards. Download the card from the guest list and share it instead.");
  }
  return deliverAccessCard(guest, send);
}
