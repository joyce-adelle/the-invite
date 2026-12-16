import "server-only";

import { mayOrganiserSignUp } from "@/config/organisers";
import { checkNewEventInput, insertEvent } from "@/lib/data/events";
import { Prisma, type Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { insertStaffAccount } from "@/lib/staff-accounts";
import { EVENT_SLUG_MAX, nthSlug, slugFromName } from "@/lib/validation/event";
import type { SignUp } from "@/lib/validation/sign-up";

// Signing up makes an event and its owner together (docs/plans/stage-5-organisers.md):
// every account belongs to one event, so there is no account without an event.
// The owner is a staff account of the event like any other ("<address>:<name>"),
// with the real email they gave kept as a contact address. The event starts as
// a draft that guests can't see, with tables the owner changes later.

/** What a new event starts with, until the owner changes it. */
export const NEW_EVENT_DEFAULTS = { timeZone: "Africa/Lagos", maxTables: 10, seatsPerTable: 10 } as const;

/** Numbered addresses ("-2" … ) to try, then a few with a random ending. */
const NUMBERED = 20;
const RANDOM_TRIES = 5;

/** Sign-ups allowed per email in an hour, so a script can't fill the database. */
export const SIGN_UPS_PER_HOUR = 5;

export class CantSignUpError extends Error {
  constructor() {
    super("This email can't sign up.");
  }
}

/** Every address this name could get is taken. */
export class NameTakenError extends Error {
  constructor() {
    super("No free address for this name.");
  }
}

/** This email made too many events in the last hour. */
export class TooManySignUpsError extends Error {
  constructor() {
    super("Too many sign-ups for this email.");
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
 * transaction. Throws CantSignUpError for an email that may not sign up,
 * TooManySignUpsError when it made too many events in the last hour, and
 * NameTakenError when every address the name could give is taken.
 */
export async function signUpEventOwner(input: SignUp): Promise<{ event: Event; ownerId: string }> {
  if (!mayOrganiserSignUp(input.email)) throw new CantSignUpError();
  const recent = await prisma.user.count({
    where: { contactEmail: input.email, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recent >= SIGN_UPS_PER_HOUR) throw new TooManySignUpsError();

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
        await tx.user.update({ where: { id: ownerId }, data: { contactEmail: input.email } });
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
