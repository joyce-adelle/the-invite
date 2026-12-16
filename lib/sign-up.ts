import "server-only";

import { checkNewEventInput, insertEvent } from "@/lib/data/events";
import { consumeInvite } from "@/lib/invites";
import { Prisma, type Event, type OrganiserInvite } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { EVENT_SLUG_MAX, nthSlug, slugFromName } from "@/lib/validation/event";
import type { SignUp } from "@/lib/validation/sign-up";

// Signing up makes an event and its owner together, from an invite
// (docs/plans/stage-5-organisers.md, stage-7-admin-console.md):
// every account belongs to one event, so there is no account without an event.
// The owner is a staff account of the event like any other ("<address>:<name>"),
// with the invite's email kept as their verified contact address. The event starts as
// a draft that guests can't see, with tables the owner changes later.

/** What a new event starts with, until the owner changes it. */
export const NEW_EVENT_DEFAULTS = { timeZone: "Africa/Lagos", maxTables: 10, seatsPerTable: 10 } as const;

/** Numbered addresses ("-2" … ) to try, then a few with a random ending. */
const NUMBERED = 20;
const RANDOM_TRIES = 5;

/** The invite was used, cancelled or ran out while signing up. */
export class InviteGoneError extends Error {
  constructor() {
    super("This invite can't be used any more.");
  }
}

/** Every address this name could get is taken. */
export class NameTakenError extends Error {
  constructor() {
    super("No free address for this name.");
  }
}

/** A short random ending: lowercase letters and digits. */
function randomEnding(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

/** The addresses to try for a name, in order. */
function candidates(base: string): string[] {
  const numbered = Array.from({ length: NUMBERED }, (_, i) => nthSlug(base, i + 1));
  // Cut room for the ending, at most 60 characters in all.
  const stem = base.slice(0, EVENT_SLUG_MAX - 5).replace(/-+$/, "");
  return [...numbered, ...Array.from({ length: RANDOM_TRIES }, () => `${stem}-${randomEnding()}`)];
}

const slugTaken = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002" &&
  JSON.stringify(error.meta ?? {}).includes("slug");

/**
 * Makes the event (a draft, at an address from its name) and its owner, in one
 * transaction, from an invite: the invite's email becomes the owner's verified
 * contact email, and the invite is used up. Throws InviteGoneError if another
 * sign-up used it first (or it ran out), and NameTakenError when every address
 * the name could give is taken.
 */
export async function signUpEventOwner(input: SignUp, invite: Pick<OrganiserInvite, "id" | "email" | "tokenHash">): Promise<{ event: Event; ownerId: string }> {
  const base = slugFromName(input.eventName);
  const tries = candidates(base);
  // Skip the addresses already used, so a common name doesn't try them one by one.
  const used = new Set((await prisma.event.findMany({ where: { slug: { in: tries } }, select: { slug: true } })).map((e) => e.slug));
  for (const slug of tries) {
    if (used.has(slug)) continue;
    const details = { slug, name: input.eventName, status: "DRAFT" as const, emailEnabled: false, ...NEW_EVENT_DEFAULTS };
    const problem = checkNewEventInput(details);
    if (problem) throw new Error(problem);
    try {
      return await prisma.$transaction(async (tx) => {
        const event = await insertEvent(tx, details);
        const ownerId = await insertStaffAccount(tx, event, { username: input.username, password: input.password }, EVENT_ROLE.OWNER);
        await tx.user.update({ where: { id: ownerId }, data: { contactEmail: invite.email, contactEmailVerified: true } });
        if (!(await consumeInvite(tx, invite, event.id))) throw new InviteGoneError();
        return { event, ownerId };
      });
    } catch (error) {
      // Someone took this address a moment ago: try the next one.
      if (slugTaken(error)) continue;
      throw error;
    }
  }
  throw new NameTakenError();
}
