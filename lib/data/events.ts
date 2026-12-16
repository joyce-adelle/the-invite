import "server-only";

import { isDesignKey } from "@/config/designs";
import type { CardLook } from "@/lib/validation/card-look";
import { isCheckInToken } from "@/lib/check-in/check-in-path";
import type { Event, Prisma, PrismaClient } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE, isPlatformSuperAdmin, type EventRole } from "@/lib/roles";
import { EVENT_NAME_MAX, EVENT_SLUG_MAX, isEventSlug, isReservedEventSlug, type EventDetails } from "@/lib/validation/event";

// Events. Every host, table, guest, help request and door count belongs to one,
// and every function in lib/data takes the event's id first and filters on it:
// a record of another event behaves exactly like one that doesn't exist.

type Client = PrismaClient | Prisma.TransactionClient;

export type { Event };

export function getEvent(id: string, client: Client = prisma): Promise<Event | null> {
  return client.event.findUnique({ where: { id } });
}

export function getEventBySlug(slug: string, client: Client = prisma): Promise<Event | null> {
  return client.event.findUnique({ where: { slug } });
}

/**
 * An event as the public may see it: by its address, unless it is still a
 * draft (a draft is "not found" to everyone but its staff, who reach it through
 * their own pages). An ended event is returned, so its page can say so.
 */
export async function getPublicEvent(slug: string): Promise<Event | null> {
  const event = await prisma.event.findUnique({ where: { slug } });
  return event && event.status !== "DRAFT" ? event : null;
}

/**
 * The event a guest's QR code belongs to, from the code alone. Used to decide
 * whether the person scanning works at that event; nothing about the guest is
 * read here, and a code that isn't a guest's gives null.
 */
export async function getEventOfCheckInToken(token: string): Promise<Event | null> {
  if (!isCheckInToken(token)) return null;
  const guest = await prisma.guest.findUnique({ where: { checkInToken: token }, select: { event: true } });
  return guest?.event ?? null;
}

export type EventListing = Pick<Event, "slug" | "name" | "status"> & { role: EventRole };

/**
 * The events a person can open, newest first, with the role they have in each:
 * every event for a platform super admin (an owner of all), otherwise the ones
 * they are a member of. A disabled account has none.
 */
export async function listEventsFor(user: { id: string; role?: string | null; banned?: boolean | null }): Promise<EventListing[]> {
  if (user.banned === true) return [];
  const select = { slug: true, name: true, status: true } as const;
  if (isPlatformSuperAdmin(user)) {
    return (await prisma.event.findMany({ select, orderBy: { createdAt: "desc" } })).map((e) => ({ ...e, role: EVENT_ROLE.OWNER }));
  }
  const rows = await prisma.eventMember.findMany({
    where: { userId: user.id },
    select: { role: true, event: { select } },
    orderBy: { event: { createdAt: "desc" } },
  });
  return rows.map((row) => ({ ...row.event, role: row.role }));
}

// --- Creating events ---

export const EVENT_TABLES_LIMIT = 500;
export const EVENT_SEATS_LIMIT = 50;

export type NewEvent = {
  slug: string;
  name: string;
  timeZone: string;
  maxTables: number;
  seatsPerTable: number;
  status?: Event["status"];
  emailEnabled?: boolean;
};

function checkNewEvent(input: NewEvent): string | null {
  if (isReservedEventSlug(input.slug)) {
    return `"${input.slug}" can't be an event's address: it is used by the app's own pages. Choose another.`;
  }
  if (!isEventSlug(input.slug)) {
    return `An event's address needs lowercase letters, digits and single hyphens, at most ${EVENT_SLUG_MAX} characters.`;
  }
  if (!input.name.trim()) return "An event needs a name.";
  if (input.name.trim().length > EVENT_NAME_MAX) return `An event's name can be at most ${EVENT_NAME_MAX} characters.`;
  try {
    new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
  } catch {
    return `"${input.timeZone}" isn't a time zone. Use one like "Africa/Lagos".`;
  }
  if (!Number.isInteger(input.maxTables) || input.maxTables < 1 || input.maxTables > EVENT_TABLES_LIMIT) {
    return `The number of tables must be a whole number from 1 to ${EVENT_TABLES_LIMIT}.`;
  }
  if (!Number.isInteger(input.seatsPerTable) || input.seatsPerTable < 1 || input.seatsPerTable > EVENT_SEATS_LIMIT) {
    return `Seats per table must be a whole number from 1 to ${EVENT_SEATS_LIMIT}.`;
  }
  return null;
}

/**
 * A new event (DRAFT unless told otherwise) with its tables 1 to maxTables,
 * all unassigned and digital. Throws with a readable message for bad input or
 * an address that is taken.
 */
export async function createEvent(input: NewEvent): Promise<Event> {
  const problem = checkNewEvent(input);
  if (problem) throw new Error(problem);
  if (await prisma.event.findUnique({ where: { slug: input.slug }, select: { id: true } })) {
    throw new Error(`There's already an event at "${input.slug}".`);
  }
  return prisma.$transaction((tx) => insertEvent(tx, input));
}

/**
 * Writes a new event and its tables inside the caller's transaction, after the
 * caller has checked the input (`checkNewEventInput`). The database still refuses
 * a taken or reserved address.
 */
export async function insertEvent(tx: Prisma.TransactionClient, input: NewEvent): Promise<Event> {
  const event = await tx.event.create({ data: { ...input, name: input.name.trim() } });
  await tx.table.createMany({
    data: Array.from({ length: input.maxTables }, (_, i) => ({
      eventId: event.id,
      number: i + 1,
      capacity: input.seatsPerTable,
    })),
  });
  return event;
}

/** What's wrong with a new event's details, or null. */
export const checkNewEventInput = (input: NewEvent): string | null => checkNewEvent(input);

/**
 * Changes an event's status: publish a draft, end a live event, or bring an
 * ended one back (which is how a mistake after the event gets fixed). Returns
 * null for an address with no event. Nothing else about the event changes, and
 * every page and action reads the status afresh, so it takes effect at once.
 */
export async function setEventStatus(slug: string, status: Event["status"]): Promise<Event | null> {
  if (!["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status)) throw new Error(`"${status}" isn't an event status.`);
  // A request to publish only means something on a draft; any other status settles it.
  const settled = status === "DRAFT" ? {} : { publishRequestedAt: null, publishNote: null };
  const { count } = await prisma.event.updateMany({ where: { slug }, data: { status, ...settled } });
  return count === 1 ? getEventBySlug(slug) : null;
}

/**
 * Saves an event's details (already checked by `eventDetailsSchema`). Only
 * these four fields change: never the address, status, email switch or tables.
 * Returns null for an event that no longer exists or has ended: an ended
 * event is read-only, and the check is repeated here so a change made between
 * the caller's check and this write can't slip through.
 */
export async function updateEventDetails(eventId: string, details: EventDetails): Promise<Event | null> {
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: { not: "ARCHIVED" } },
    data: {
      name: details.name,
      timeZone: details.timeZone,
      venue: details.venue,
      colourOfTheDay: details.colourOfTheDay,
    },
  });
  return count === 1 ? getEvent(eventId) : null;
}

/**
 * Changes which card design an event prints on. Only the design: never the
 * details, address or status. Returns null for an event that doesn't exist or
 * has ended, and refuses a key that isn't in the library (config/designs.ts).
 */
export async function updateEventDesign(eventId: string, designKey: string): Promise<Event | null> {
  if (!isDesignKey(designKey)) throw new Error(`"${designKey}" isn't a card design.`);
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: { not: "ARCHIVED" } },
    data: { designKey },
  });
  return count === 1 ? getEvent(eventId) : null;
}

/** Saves the card's front lines and colour (already checked against the design). Null for a missing or ended event. */
export async function updateEventLook(eventId: string, look: CardLook): Promise<Event | null> {
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: { not: "ARCHIVED" } },
    data: { cardLine1: look.cardLine1, cardLine2: look.cardLine2, cardColourKey: look.cardColourKey },
  });
  return count === 1 ? getEvent(eventId) : null;
}

// --- Asking to publish (the platform Admin approves) ---

/** The owner asks the Admin to publish their draft. False when it isn't a draft. */
export async function requestPublish(eventId: string): Promise<boolean> {
  // Asking again while already waiting keeps the original place in the queue.
  const waiting = await prisma.event.count({ where: { id: eventId, status: "DRAFT", publishRequestedAt: { not: null } } });
  if (waiting === 1) return true;
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: "DRAFT", publishRequestedAt: null },
    data: { publishRequestedAt: new Date(), publishNote: null },
  });
  if (count === 1) return true;
  // Another request (a second click) got there first: it is waiting all the same.
  return (await prisma.event.count({ where: { id: eventId, status: "DRAFT", publishRequestedAt: { not: null } } })) === 1;
}

/** The owner takes the request back. False when there was none. */
export async function withdrawPublishRequest(eventId: string): Promise<boolean> {
  const { count } = await prisma.event.updateMany({
    where: { id: eventId, status: "DRAFT", publishRequestedAt: { not: null } },
    data: { publishRequestedAt: null },
  });
  return count === 1;
}

export type PublishRequest = Pick<
  Event,
  "id" | "slug" | "name" | "publishRequestedAt" | "updatedAt" | "timeZone" | "designKey" | "venue" | "maxTables" | "seatsPerTable"
> & {
  owners: { username: string; contactEmail: string | null }[];
};

/** Drafts waiting for the Admin, oldest request first, with who owns each. */
export async function listPublishRequests(): Promise<PublishRequest[]> {
  const rows = await prisma.event.findMany({
    where: { status: "DRAFT", publishRequestedAt: { not: null } },
    orderBy: { publishRequestedAt: "asc" },
    select: {
      id: true,
      slug: true,
      name: true,
      publishRequestedAt: true,
      updatedAt: true,
      timeZone: true,
      designKey: true,
      venue: true,
      maxTables: true,
      seatsPerTable: true,
      members: {
        where: { role: "OWNER" },
        select: { user: { select: { displayUsername: true, username: true, name: true, contactEmail: true } } },
      },
    },
  });
  return rows.map(({ members, ...event }) => ({
    ...event,
    owners: members.map(({ user }) => ({ username: user.displayUsername ?? user.username ?? user.name, contactEmail: user.contactEmail })),
  }));
}

/**
 * What the Admin decided on: the event as they saw it (`seen` is its
 * `updatedAt` then). If the owner changed anything since, or took the request
 * back and asked again, the decision applies to nothing and they look again.
 */
type Seen = { eventId: string; seen: Date };
export type DecisionOutcome = { slug: string } | "changed" | "gone";

async function decide({ eventId, seen }: Seen, data: Prisma.EventUpdateManyMutationInput): Promise<DecisionOutcome> {
  const where = { id: eventId, status: "DRAFT" as const, publishRequestedAt: { not: null } };
  const { count } = await prisma.event.updateMany({ where: { ...where, updatedAt: seen }, data });
  if (count === 1) return { slug: (await prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { slug: true } })).slug };
  return (await prisma.event.count({ where })) === 1 ? "changed" : "gone";
}

/** The Admin publishes a waiting draft, as they saw it. */
export function approvePublish(seen: Seen): Promise<DecisionOutcome> {
  return decide(seen, { status: "PUBLISHED", publishRequestedAt: null, publishNote: null });
}

/** The Admin turns a request down, saying why; the event stays a draft. */
export function declinePublish(seen: Seen, note: string): Promise<DecisionOutcome> {
  return decide(seen, { publishRequestedAt: null, publishNote: note });
}
