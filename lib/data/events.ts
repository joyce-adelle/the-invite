import "server-only";

import { cache } from "react";

import type { Event, Prisma, PrismaClient } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";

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
 * TEMPORARY (stage 2, PR 1): the event the app's pages and actions work on
 * until event addresses (/e/<slug>, /admin/<slug>) arrive in PR 3, which
 * removes this. It is the oldest event, which in production is event #1.
 */
export const getCurrentEvent = cache(async (): Promise<Event> => {
  const event = await prisma.event.findFirst({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!event) throw new Error("There are no events yet. Run `npm run db:seed` to create one.");
  return event;
});

// --- Creating events ---

export const EVENT_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const EVENT_SLUG_MAX = 60;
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
  if (!EVENT_SLUG_PATTERN.test(input.slug) || input.slug.length > EVENT_SLUG_MAX) {
    return `An event's address needs lowercase letters, digits and single hyphens, at most ${EVENT_SLUG_MAX} characters.`;
  }
  if (!input.name.trim()) return "An event needs a name.";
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
  return prisma.$transaction(async (tx) => {
    const event = await tx.event.create({ data: { ...input, name: input.name.trim() } });
    await tx.table.createMany({
      data: Array.from({ length: input.maxTables }, (_, i) => ({
        eventId: event.id,
        number: i + 1,
        capacity: input.seatsPerTable,
      })),
    });
    return event;
  });
}
