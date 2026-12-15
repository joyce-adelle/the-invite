import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma, PrismaClient } from "@/lib/generated/prisma/client";
import { HostWithTables, PublicHost } from "@/types/hosts";

// Reading hosts and their tables, always within one event. Hosts are managed
// by managers on /manage/hosts (lib/data/host-management.ts).

type Client = PrismaClient | Prisma.TransactionClient;

// Tables are filled in ascending number order when guests are approved.
const withTables = {
  tables: { orderBy: { number: "asc" } },
} satisfies Prisma.HostInclude;

export function getHosts(eventId: string, client: Client = prisma): Promise<HostWithTables[]> {
  return client.host.findMany({ where: { eventId }, include: withTables, orderBy: { id: "asc" } });
}

export function getHost(eventId: string, id: string, client: Client = prisma): Promise<HostWithTables | null> {
  return client.host.findUnique({ where: { eventId_id: { eventId, id } }, include: withTables });
}

// --- Public reads ---

const publicFields = { slug: true, name: true } satisfies Prisma.HostSelect;

/** Hosts on the public page: only those taking requests. A hidden host is "not found" to the public. */
export function getPublicHosts(eventId: string): Promise<PublicHost[]> {
  return prisma.host.findMany({
    where: { eventId, acceptingRequests: true },
    select: publicFields,
    orderBy: { slug: "asc" },
  });
}

/** A host by its public address (its slug), if it is taking requests. */
export function getPublicHost(eventId: string, slug: string): Promise<PublicHost | null> {
  return prisma.host.findFirst({ where: { eventId, slug, acceptingRequests: true }, select: publicFields });
}

/**
 * For saving a public request: the host behind an address, with its id, if it
 * is taking requests. Server code only; pages get `getPublicHost`.
 */
export function getRequestableHost(
  eventId: string,
  slug: string,
): Promise<(PublicHost & { id: string }) | null> {
  return prisma.host.findFirst({
    where: { eventId, slug, acceptingRequests: true },
    select: { ...publicFields, id: true },
  });
}

/** A host's name, hidden or not: what an access card prints under "Guest Type". */
export async function getHostName(eventId: string, id: string): Promise<string | null> {
  return (await prisma.host.findUnique({ where: { eventId_id: { eventId, id } }, select: { name: true } }))?.name ?? null;
}
