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
