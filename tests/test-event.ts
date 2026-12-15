import { prisma } from "@/lib/prisma";
import type { Event } from "@/lib/generated/prisma/client";

// Each database test file works in an event of its own, made fresh in
// `before` and removed, with everything in it (its staff accounts too), in `after`. Slugs start
// "test-" and are unique per file, so files never see each other's data.

/** Removes the event with this slug and everything that belongs to it. */
export async function deleteTestEvent(slug: string): Promise<void> {
  const event = await prisma.event.findUnique({ where: { slug }, select: { id: true } });
  if (!event) return;
  const eventId = event.id;
  await prisma.physicalArrival.deleteMany({ where: { eventId } });
  await prisma.guest.deleteMany({ where: { eventId } });
  await prisma.invitationSupportRequest.deleteMany({ where: { eventId } });
  await prisma.table.deleteMany({ where: { eventId } });
  await prisma.host.deleteMany({ where: { eventId } });
  // After the guests and door counts, which hold the people who made them in place.
  await prisma.eventMember.deleteMany({ where: { eventId } });
  await prisma.user.deleteMany({ where: { ownerEventId: eventId } });
  await prisma.event.delete({ where: { id: eventId } });
}

/**
 * A fresh, published event with no hosts or tables (tests make their own).
 * Anything left over from an earlier run with the same slug is removed first.
 */
export async function createTestEvent(
  slug: string,
  settings: Partial<Pick<Event, "maxTables" | "seatsPerTable" | "status" | "emailEnabled" | "name">> = {},
): Promise<Event> {
  if (!slug.startsWith("test-")) throw new Error(`Test event slugs start with "test-" (got "${slug}").`);
  await deleteTestEvent(slug);
  return prisma.event.create({
    data: {
      slug,
      name: settings.name ?? `Test event ${slug}`,
      timeZone: "Africa/Lagos",
      status: settings.status ?? "PUBLISHED",
      emailEnabled: settings.emailEnabled ?? true,
      maxTables: settings.maxTables ?? 80,
      seatsPerTable: settings.seatsPerTable ?? 10,
    },
  });
}
