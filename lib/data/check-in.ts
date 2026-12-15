import "server-only";

import { generateCheckInToken, isCheckInToken } from "@/lib/check-in/check-in";
import { GuestError } from "@/lib/data/errors";
import { GuestStatus, Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CheckInOutcome, CheckInView } from "@/types/check-in";

// Check-in at the door, within one event (`eventId` first): a token of another
// event's guest is "not found". The server decides everything here: who the
// guest is (from the token), whether they may enter (their current status), and
// whether they already did. Nothing the browser sends can say otherwise.

const select = {
  name: true,
  tableNumber: true,
  status: true,
  checkedInAt: true,
  host: { select: { name: true } },
  checkedInByUser: { select: { username: true, displayUsername: true, name: true } },
} satisfies Prisma.GuestSelect;

/** The manager is shown by username, never by their database id. */
function toView({
  host,
  checkedInByUser,
  ...guest
}: Prisma.GuestGetPayload<{ select: typeof select }>): CheckInView {
  return {
    ...guest,
    hostName: host.name,
    checkedInBy: checkedInByUser
      ? (checkedInByUser.displayUsername ?? checkedInByUser.username ?? checkedInByUser.name)
      : null,
  };
}

/** The guest behind a token, or null for a token that doesn't belong to anyone. */
export async function getCheckInView(eventId: string, token: string): Promise<CheckInView | null> {
  if (!isCheckInToken(token)) return null;
  const guest = await prisma.guest.findUnique({ where: { checkInToken: token, eventId }, select });
  return guest ? toView(guest) : null;
}

/**
 * Lets a guest in, once. The whole decision is one conditional UPDATE: it only
 * matches an APPROVED guest whose check-in fields are both still empty, and it
 * fills both in the same statement. Two managers confirming at the same moment
 * race on that row; the database lets one through, and the other finds it no
 * longer matches and is told the guest already checked in, with the first
 * manager's details, which are never overwritten.
 *
 * `staffId` is the signed-in manager.
 */
export async function checkInGuest(eventId: string, token: string, staffId: string): Promise<CheckInOutcome> {
  if (typeof staffId !== "string" || !staffId.trim()) {
    throw new Error("A check-in has to name the manager who did it.");
  }
  if (!isCheckInToken(token)) return { outcome: "not-found" };

  const { count } = await prisma.guest.updateMany({
    where: { checkInToken: token, eventId, status: GuestStatus.APPROVED, checkedInAt: null, checkedInBy: null },
    data: { checkedInAt: new Date(), checkedInBy: staffId },
  });

  const row = await prisma.guest.findUnique({ where: { checkInToken: token, eventId }, select });
  if (!row) return { outcome: "not-found" };
  const guest = toView(row);

  if (count === 1) return { outcome: "checked-in", guest };
  if (guest.status !== GuestStatus.APPROVED) return { outcome: "not-eligible", guest };
  if (guest.checkedInAt) return { outcome: "already-checked-in", guest };
  // Approved and not checked in, yet nothing was updated: the guest changed under us
  // (say, cancelled and approved again). Better to fail than to claim a check-in.
  throw new Error("The check-in could not be recorded. Please try again.");
}

/**
 * The guest's check-in token, made on the spot for an approved guest who has
 * none yet (someone approved before QR codes existed). An existing token is
 * never replaced, however many times or at once this is called: the
 * conditional update only fills an empty column.
 */
export async function ensureCheckInToken(eventId: string, guestId: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const guest = await prisma.guest.findUnique({
      where: { id: guestId, eventId },
      select: { checkInToken: true, status: true },
    });
    if (!guest) throw new GuestError("GUEST_NOT_FOUND", `No guest with id ${guestId}.`);
    if (guest.checkInToken) return guest.checkInToken;
    if (guest.status !== GuestStatus.APPROVED) {
      throw new GuestError("INVALID_STATUS", "Only approved guests have a check-in code.");
    }

    try {
      await prisma.guest.updateMany({
        where: { id: guestId, eventId, status: GuestStatus.APPROVED, checkInToken: null },
        data: { checkInToken: generateCheckInToken() },
      });
    } catch (error) {
      // A random collision with another guest's token: pick another.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    }
    // Read again: if another request filled it first, theirs is the one to use.
  }
  throw new Error(`Could not make a check-in code for guest ${guestId}.`);
}
