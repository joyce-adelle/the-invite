import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { getCurrentEvent } from "@/lib/data/events";
import { accessFor, type EventAccess } from "@/lib/event-access";
import { EVENT_ROLE, homeFor, type EventRole } from "@/lib/roles";

// Server-side access checks. Every protected page, server action and route
// handler must call one of these itself: layouts don't re-run on client
// navigation. The session is looked up in the database on every request, and
// the role and disabled flag come from that row, never from the browser.
//
// Roles are per event (lib/event-access.ts). Until event addresses exist, every
// check here is against the app's current event (getCurrentEvent); PR 3 replaces
// these with checks against the event in the address.

/** The signed-in user's session, whatever their role, or null. */
export const getCurrentSession = cache(async () => auth.api.getSession({ headers: await headers() }));

const getAccess = cache(async (min: EventRole): Promise<EventAccess | null> => {
  const session = await getCurrentSession();
  // Nobody signed in has no standing anywhere, so no event is looked up for them: that
  // costs a query on every public sign-in page view, and fails outright on a database
  // that has no events yet.
  if (!session) return null;
  return accessFor(session, await getCurrentEvent(), min);
});

/** The standing of an active admin (or owner) in the current event, or null. A check-in account is not an admin. */
export const getAdminSession = () => getAccess(EVENT_ROLE.ADMIN);

/** The standing of an active owner (or platform super admin) in the current event, or null. */
export const getOwnerSession = () => getAccess(EVENT_ROLE.OWNER);

/** The standing of anyone allowed to check guests in (check-in, admin or owner), or null. */
export const getCheckInSession = () => getAccess(EVENT_ROLE.CHECK_IN);

/**
 * For admin pages and server actions. A signed-out visitor goes to the login
 * page; a check-in account is sent to its own check-in page instead.
 */
export async function requireAdmin() {
  const access = await getAdminSession();
  if (access) return access;
  const checkIn = await getCheckInSession();
  redirect(checkIn ? homeFor(checkIn.role) : "/admin/login");
}

/** For the check-in pages: anyone who may check guests in, or off to sign in. */
export async function requireCheckIn() {
  const access = await getCheckInSession();
  if (!access) redirect("/admin/login");
  return access;
}

/**
 * For owner pages and server actions (host management, table settings,
 * managing admins). An ordinary admin is sent back to the dashboard; anyone
 * else is handled as requireAdmin() does.
 */
export async function requireOwner() {
  const access = await requireAdmin();
  if (access.role !== EVENT_ROLE.OWNER) redirect("/admin");
  return access;
}
