import "server-only";

import { randomInt, randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import type { Event, Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { PLATFORM_ROLE } from "@/lib/roles";

// What the platform Admin's console (/admin) reads and changes across every
// event. No access checks here: callers check for an active platform Admin
// first (lib/actions/admin.ts, the /admin pages). Every change that the Admin
// decides on from a page they looked at carries `seen` (the event's updatedAt
// then), so a change made by someone else in between makes it apply to nothing.

export type OwnerSummary = { id: string; username: string; contactEmail: string | null; disabled: boolean };

export type AdminEventRow = Pick<
  Event,
  "id" | "slug" | "name" | "status" | "emailEnabled" | "createdAt" | "updatedAt" | "publishRequestedAt" | "designKey" | "timeZone"
> & { owners: OwnerSummary[]; approvedGuests: number };

const ownerSelect = {
  where: { role: "OWNER" as const },
  select: { user: { select: { id: true, displayUsername: true, username: true, name: true, contactEmail: true, banned: true } } },
};

type OwnerRow = { user: { id: string; displayUsername: string | null; username: string | null; name: string; contactEmail: string | null; banned: boolean } };
const toOwner = ({ user }: OwnerRow): OwnerSummary => ({
  id: user.id,
  username: user.displayUsername ?? user.username ?? user.name,
  contactEmail: user.contactEmail,
  disabled: user.banned,
});

const rowSelect = {
  id: true,
  slug: true,
  name: true,
  status: true,
  emailEnabled: true,
  createdAt: true,
  updatedAt: true,
  publishRequestedAt: true,
  designKey: true,
  timeZone: true,
  members: ownerSelect,
  _count: { select: { guests: { where: { status: "APPROVED" as const } } } },
} satisfies Prisma.EventSelect;

type Row = Prisma.EventGetPayload<{ select: typeof rowSelect }>;
const toRow = ({ members, _count, ...event }: Row): AdminEventRow => ({
  ...event,
  owners: members.map(toOwner),
  approvedGuests: _count.guests,
});

/** How many events the list shows at once; more means searching. */
export const EVENT_LIST_LIMIT = 200;

/** The newest events (at most EVENT_LIST_LIMIT); `search` matches the name or address, without case. `more` says some weren't shown. */
export async function listEventsForAdmin(search = ""): Promise<{ events: AdminEventRow[]; more: boolean }> {
  const q = search.trim().slice(0, 80);
  const rows = await prisma.event.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] } : {},
    orderBy: { createdAt: "desc" },
    take: EVENT_LIST_LIMIT + 1,
    select: rowSelect,
  });
  return { events: rows.slice(0, EVENT_LIST_LIMIT).map(toRow), more: rows.length > EVENT_LIST_LIMIT };
}

/** One event, with its owners. */
export async function getEventForAdmin(id: string): Promise<AdminEventRow | null> {
  const row = await prisma.event.findUnique({ where: { id }, select: rowSelect });
  return row ? toRow(row) : null;
}

/** Live events changed in the last `days` days, newest change first, so the Admin can look. */
export async function recentlyChangedLiveEvents(days = 7): Promise<AdminEventRow[]> {
  const rows = await prisma.event.findMany({
    where: { status: "PUBLISHED", updatedAt: { gt: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: rowSelect,
  });
  return rows.map(toRow);
}

export type Seen = { eventId: string; seen: Date };
export type ChangeOutcome = { slug: string } | "changed" | "gone" | "not-allowed";

/** Applies `data` only to the event as the Admin saw it, and only from one of `from`. */
async function changeSeen({ eventId, seen }: Seen, from: Event["status"][], data: Prisma.EventUpdateManyMutationInput): Promise<ChangeOutcome> {
  const { count } = await prisma.event.updateMany({ where: { id: eventId, status: { in: from }, updatedAt: seen }, data });
  if (count === 1) return { slug: (await prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { slug: true } })).slug };
  const now = await prisma.event.findUnique({ where: { id: eventId }, select: { updatedAt: true } });
  if (!now) return "gone";
  // Unchanged since the Admin looked, so it's the change itself that doesn't apply (say, ending an ended event).
  return now.updatedAt.getTime() === seen.getTime() ? "not-allowed" : "changed";
}

/** What the Admin may do to an event's status from the console. */
export const STATUS_CHANGES = {
  publish: { from: ["DRAFT", "ARCHIVED"], to: "PUBLISHED" },
  end: { from: ["PUBLISHED"], to: "ARCHIVED" },
} as const satisfies Record<string, { from: Event["status"][]; to: Event["status"] }>;
export type StatusChange = keyof typeof STATUS_CHANGES;

export function changeEventStatus(seen: Seen, change: StatusChange): Promise<ChangeOutcome> {
  const { from, to } = STATUS_CHANGES[change];
  // Any other status settles a request to publish.
  return changeSeen(seen, [...from], { status: to, publishRequestedAt: null, publishNote: null });
}

export function setEventEmail(seen: Seen, emailEnabled: boolean): Promise<ChangeOutcome> {
  return changeSeen(seen, ["DRAFT", "PUBLISHED"], { emailEnabled });
}

// --- Owner accounts ---

/** A password that is easy to read out: three groups of four, no look-alike letters. */
export function generatePassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `${group()}-${group()}-${group()}`;
}

/**
 * The owner of this event with this id: an account that belongs to this event
 * alone (so a change here can't reach another event), and never a platform Admin.
 */
async function findOwner(eventId: string, userId: string) {
  const member = await prisma.eventMember.findUnique({
    where: { eventId_userId: { eventId, userId } },
    select: { role: true, user: { select: { id: true, role: true, ownerEventId: true } } },
  });
  const user = member?.user;
  return member?.role === "OWNER" && user && user.ownerEventId === eventId && user.role !== PLATFORM_ROLE.SUPER_ADMIN ? user : null;
}

/** Gives an event's owner a new password (returned once, to pass on) and signs them out everywhere. Null if not its owner. */
export async function resetOwnerPassword(eventId: string, userId: string): Promise<string | null> {
  if (!(await findOwner(eventId, userId))) return null;
  const password = generatePassword();
  const hash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.account.updateMany({ where: { userId, providerId: "credential" }, data: { password: hash } });
    if (count === 0) await tx.account.create({ data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password: hash } });
    await tx.session.deleteMany({ where: { userId } });
  });
  return password;
}

/** Disables (signing them out everywhere) or re-enables an event's owner. False if not its owner. */
export async function setOwnerDisabled(eventId: string, userId: string, disabled: boolean): Promise<boolean> {
  if (!(await findOwner(eventId, userId))) return false;
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { banned: disabled, banReason: disabled ? "Disabled by the platform Admin" : null, banExpires: null } }),
    ...(disabled ? [prisma.session.deleteMany({ where: { userId } })] : []),
  ]);
  return true;
}

// --- Old drafts (7d) ---

/** A draft nobody has changed for this many days, with no guests, may be deleted. */
export const OLD_DRAFT_DAYS = 30;

export type OldDraft = Pick<Event, "id" | "slug" | "name" | "createdAt" | "updatedAt" | "timeZone"> & { owners: OwnerSummary[] };

const oldDraftWhere = (): Prisma.EventWhereInput => {
  const cutoff = new Date(Date.now() - OLD_DRAFT_DAYS * 24 * 60 * 60 * 1000);
  return {
    status: "DRAFT",
    publishRequestedAt: null,
    updatedAt: { lt: cutoff },
    // Hosts, tables and accounts don't change the event's own date, but setting them up
    // means signing in: nobody from the event may have used it lately.
    staffAccounts: { none: { sessions: { some: { updatedAt: { gt: cutoff } } } } },
    // Anything a guest or the door left is history worth keeping: such a draft stays.
    guests: { none: {} },
    supportRequests: { none: {} },
    physicalArrivals: { none: {} },
  };
};

/**
 * Drafts nobody has changed or signed in to for OLD_DRAFT_DAYS, with no guests,
 * help requests or door counts and no request to publish, oldest first.
 */
export async function listOldDrafts(): Promise<OldDraft[]> {
  const rows = await prisma.event.findMany({
    where: oldDraftWhere(),
    orderBy: { updatedAt: "asc" },
    take: 200,
    select: { id: true, slug: true, name: true, createdAt: true, updatedAt: true, timeZone: true, members: ownerSelect },
  });
  return rows.map(({ members, ...event }) => ({ ...event, owners: members.map(toOwner) }));
}

/**
 * Deletes an old draft and everything in it (tables, hosts, help requests, its
 * staff accounts), freeing its address. Only one that still qualifies and is as
 * the Admin saw it; an invite that made it keeps its record without the event.
 */
export async function deleteOldDraft({ eventId, seen }: Seen): Promise<"deleted" | "changed" | "gone"> {
  return prisma.$transaction(async (tx) => {
    // Hold the event still, so a guest added meanwhile waits for this (and then finds no event).
    await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
    const event = await tx.event.findFirst({ where: { id: eventId, ...oldDraftWhere() }, select: { id: true, updatedAt: true } });
    if (!event) return (await tx.event.count({ where: { id: eventId } })) === 1 ? "changed" : "gone";
    if (event.updatedAt.getTime() !== seen.getTime()) return "changed";
    await tx.table.deleteMany({ where: { eventId } });
    await tx.host.deleteMany({ where: { eventId } });
    await tx.eventMember.deleteMany({ where: { eventId } });
    await tx.user.deleteMany({ where: { ownerEventId: eventId } });
    await tx.event.delete({ where: { id: eventId } });
    return "deleted";
  });
}
