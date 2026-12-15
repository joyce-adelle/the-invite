import "server-only";

import { auth } from "@/lib/auth";
import type { Event } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { atLeast, EVENT_ROLE, isPlatformSuperAdmin, type AccessUser, type EventRole } from "@/lib/roles";

// What someone may do in one event. The event comes from the server (a page's
// address, or for now getCurrentEvent), who they are comes from the verified
// session, and their role comes from the database: nothing the browser sends
// can change any of it. A role in one event gives nothing in another.

type Session = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

/** A signed-in user's standing in one event. `user` and `session` are Better Auth's own. */
export type EventAccess = Session & { event: Event; role: EventRole };

/**
 * The user's role in the event: none for a disabled account or a stranger to
 * the event, owner for a platform super admin, and otherwise what their
 * membership says. One read.
 */
export async function roleIn(user: AccessUser & { id: string }, eventId: string): Promise<EventRole | null> {
  if (user.banned === true) return null;
  if (isPlatformSuperAdmin(user)) return EVENT_ROLE.OWNER;
  const member = await prisma.eventMember.findUnique({
    where: { eventId_userId: { eventId, userId: user.id } },
    select: { role: true },
  });
  return member?.role ?? null;
}

/** Why a change is refused to an event that isn't live, in words that fit its status. Shown as it is. */
export function eventNotEditableReason(event: Pick<Event, "status">): string {
  return event.status === "DRAFT"
    ? "This event isn't open yet: it can't be changed until it is published."
    : "This event has ended and can't be changed.";
}

/**
 * Whether the event can be changed by this person: while it is live
 * (PUBLISHED). An ended event is read-only for everyone, and a draft only the
 * platform super admin can change, until organisers can publish.
 */
export function eventAllowsWrites(event: Pick<Event, "status">, user: AccessUser): boolean {
  return event.status === "PUBLISHED" || (event.status === "DRAFT" && isPlatformSuperAdmin(user));
}

/**
 * The session's standing in the event, if it has at least `min`. With
 * `write`, also only if the event can be changed by them (`eventAllowsWrites`).
 */
export async function accessFor(
  session: Session | null,
  event: Event,
  min: EventRole,
  { write = false }: { write?: boolean } = {},
): Promise<EventAccess | null> {
  if (!session) return null;
  const role = await roleIn(session.user, event.id);
  if (!atLeast(role, min)) return null;
  if (write && !eventAllowsWrites(event, session.user)) return null;
  return { ...session, event, role: role! };
}

/** Like `accessFor`, for code that only has request headers (the staff account functions). */
export async function accessFromHeaders(
  headers: Headers,
  event: Event,
  min: EventRole,
  opts?: { write?: boolean },
): Promise<EventAccess | null> {
  return accessFor(await auth.api.getSession({ headers }), event, min, opts);
}
