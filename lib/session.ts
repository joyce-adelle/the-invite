import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { getEventBySlug } from "@/lib/data/events";
import { accessFor, eventAllowsWrites, eventNotEditableReason, type EventAccess } from "@/lib/event-access";
import type { Event } from "@/lib/generated/prisma/client";
import { routes } from "@/lib/routes";
import { atLeast, EVENT_ROLE, homeFor, isPlatformSuperAdmin, type EventRole } from "@/lib/roles";

// Server-side access checks. Every protected page, server action and route
// handler must call one of these itself, with the event's address: layouts
// don't re-run on client navigation. The session is looked up in the database
// on every request, and the role and disabled flag come from that row, never
// from the browser. What someone may do is decided per event
// (lib/event-access.ts): a role in one event gives nothing in another.

/** The signed-in user's session, whatever their role, or null. */
export const getCurrentSession = cache(async () => auth.api.getSession({ headers: await headers() }));

/** The event at this address, whatever its status, or null. Looked up once per request. */
export const findEvent = cache((slug: string) => getEventBySlug(slug));

/**
 * The person's standing in the event at this address, if they have at least
 * `min` there, or null: signed out, a stranger to the event, or no such event,
 * which can't be told apart.
 */
export const getEventAccess = cache(async (slug: string, min: EventRole): Promise<EventAccess | null> => {
  const session = await getCurrentSession();
  // Nobody signed in has no standing anywhere, so no event is looked up for them.
  if (!session) return null;
  const event = await findEvent(slug);
  return event ? accessFor(session, event, min) : null;
});

/**
 * The person's standing in an event already in hand (the one behind a QR code,
 * say), or null. Nothing is looked up for someone signed out.
 */
export async function getAccessIn(event: Event, min: EventRole): Promise<EventAccess | null> {
  const session = await getCurrentSession();
  return session ? accessFor(session, event, min) : null;
}

/**
 * For pages and server actions in an event. A signed-out visitor goes to the
 * sign-in page for that event. Someone with a role that isn't enough is sent to
 * where their role belongs (a check-in account away from the manage pages, an
 * manager back to the dashboard from owner pages). A stranger to the event, and an
 * event that doesn't exist, are both "not found": nothing says which events exist.
 */
export async function requireEventRole(slug: string, min: EventRole): Promise<EventAccess> {
  const session = await getCurrentSession();
  if (!session) redirect(routes.login({ event: slug }));

  const access = await getEventAccess(slug, min);
  if (access) return access;

  // Signed in, but not enough for this page: do they have any role here?
  const some = await getEventAccess(slug, EVENT_ROLE.CHECK_IN);
  if (!some) notFound();
  redirect(atLeast(some.role, EVENT_ROLE.MANAGER) ? routes.manage(slug) : homeFor(some.role, slug));
}

/**
 * For server actions that change the event: `requireEventRole`, and then the
 * event itself must be one that can be changed (an ended event is read-only,
 * even for its owner; a draft is set up by its own staff). The
 * refusal is a message to show, not a redirect.
 */
export async function requireEventWrite(
  slug: string,
  min: EventRole,
): Promise<{ access: EventAccess } | { refused: string }> {
  const access = await requireEventRole(slug, min);
  if (!eventAllowsWrites(access.event, access.user)) return { refused: eventNotEditableReason(access.event) };
  return { access };
}

/** The signed-in platform Admin, or null for anyone else (signed out, disabled, or not an Admin). */
export async function getPlatformAdmin() {
  const session = await getCurrentSession();
  return session && isPlatformSuperAdmin(session.user) ? session : null;
}

/**
 * For the Admin's own pages (/admin). Signed out goes to sign in; anyone else
 * signed in gets "not found", so nothing says the page exists.
 */
export async function requirePlatformAdmin() {
  const session = await getCurrentSession();
  if (!session) redirect(routes.login());
  if (!isPlatformSuperAdmin(session.user)) notFound();
  return session;
}
