// Who may do what. Two kinds of role, kept apart:
//
// PLATFORM role, `users.role` (Better Auth's admin plugin, lib/auth.ts):
//   super_admin  runs the whole platform: made only by the seed
//                (ADMIN_USERNAME). Acts as an owner in every event, and is the
//                only account that may use Better Auth's own admin API.
//   user         everyone else.
//
// EVENT role, a row in `event_members` (lib/event-access.ts), per event:
//   OWNER        runs the event: everything an admin can do, plus hosts, tables
//                and the event's admins
//   ADMIN        guests, cards, check-in, help requests and check-in accounts
//   CHECK_IN     only the check-in pages: view a scanned guest and confirm entry
//
// A role in one event gives nothing in another. A disabled account (`banned`)
// has no permissions at all, whatever its roles.
// No Node or server imports here, so pages and components can share it.

import { routes } from "@/lib/routes";

export const PLATFORM_ROLE = {
  SUPER_ADMIN: "super_admin",
  USER: "user",
} as const;

export type PlatformRole = (typeof PLATFORM_ROLE)[keyof typeof PLATFORM_ROLE];

export const EVENT_ROLE = {
  OWNER: "OWNER",
  ADMIN: "ADMIN",
  CHECK_IN: "CHECK_IN",
} as const;

export type EventRole = (typeof EVENT_ROLE)[keyof typeof EVENT_ROLE];

/** The roles a staff account can be given in the app. An owner is only ever made by a platform super admin. */
export type CreatableRole = typeof EVENT_ROLE.ADMIN | typeof EVENT_ROLE.CHECK_IN;

const RANK: Record<EventRole, number> = {
  [EVENT_ROLE.CHECK_IN]: 1,
  [EVENT_ROLE.ADMIN]: 2,
  [EVENT_ROLE.OWNER]: 3,
};

/** True when `role` is `min` or higher. No role at all is never enough. */
export function atLeast(role: EventRole | null | undefined, min: EventRole): boolean {
  return role != null && RANK[role] >= RANK[min];
}

/** The fields of a Better Auth user that decide platform access. */
export type AccessUser = { role?: string | null; banned?: boolean | null };

const isActive = (user: AccessUser) => user.banned !== true;

/** Runs the platform, and is an owner in every event. */
export function isPlatformSuperAdmin(user: AccessUser): boolean {
  return isActive(user) && user.role === PLATFORM_ROLE.SUPER_ADMIN;
}

/** Where someone goes in an event after signing in, when nothing more specific was asked for. */
export function homeFor(role: EventRole | null | undefined, slug: string): string {
  return atLeast(role, EVENT_ROLE.ADMIN) ? routes.admin(slug) : routes.checkIn(slug);
}
