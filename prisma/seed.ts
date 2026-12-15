// Development data: two published events, and the super admin.
// Run with `npm run db:seed`.
//
// The two events deliberately overlap: the same host names, the same table
// numbers and a guest with the same name in each, so everyday local work goes
// through the code paths that keep one event's data apart from another's.
//
// Safe to re-run: events are matched by slug, hosts by slug within their event
// and tables by number within their event, and updated in place. Nothing is
// deleted, because guests may reference hosts and tables.

import { randomUUID } from "node:crypto";

import { createEvent, getEventBySlug } from "../lib/data/events";
import { prisma } from "../lib/prisma";
import { normalizeName } from "../lib/utils";
import { seedAdmin } from "./seed-admin";

type SeedEvent = {
  slug: string;
  name: string;
  timeZone: string;
  seatsPerTable: number;
  /** Hosts in table order: each takes the next `tables` table numbers. */
  hosts: { slug: string; name: string; tables: number }[];
  /** A pending request per name, to the first host. */
  guests: string[];
};

const EVENTS: SeedEvent[] = [
  {
    slug: "demo-party",
    name: "Demo Party",
    timeZone: "Africa/Lagos",
    seatsPerTable: 10,
    hosts: [
      { slug: "host-one", name: "Host One's Guests", tables: 10 },
      { slug: "host-two", name: "Host Two's Guests", tables: 9 },
      { slug: "host-three", name: "Host Three's Guests", tables: 10 },
      { slug: "host-four", name: "Host Four's Guests", tables: 8 },
      { slug: "host-five", name: "Host Five's Guests", tables: 8 },
      { slug: "host-six", name: "Host Six's Guests", tables: 7 },
      { slug: "host-seven", name: "Host Seven's Guests", tables: 7 },
      { slug: "host-eight", name: "Host Eight's Guests", tables: 6 },
      { slug: "host-nine", name: "Host Nine's Guests", tables: 5 },
      { slug: "host-ten", name: "Host Ten's Guests", tables: 6 },
      { slug: "host-eleven", name: "Host Eleven's Guests", tables: 3 },
      { slug: "host-twelve", name: "Host Twelve's Guests", tables: 1 },
    ],
    guests: ["Ada Lovelace"],
  },
  {
    slug: "second-demo",
    name: "Second Demo",
    timeZone: "Europe/London",
    seatsPerTable: 8,
    hosts: [
      { slug: "host-one", name: "Host One's Guests", tables: 3 },
      { slug: "host-two", name: "Host Two's Guests", tables: 2 },
    ],
    guests: ["Ada Lovelace"],
  },
];

async function seedEvent(seed: SeedEvent) {
  const maxTables = seed.hosts.reduce((sum, host) => sum + host.tables, 0);
  const event =
    (await getEventBySlug(seed.slug)) ??
    (await createEvent({
      slug: seed.slug,
      name: seed.name,
      timeZone: seed.timeZone,
      maxTables,
      seatsPerTable: seed.seatsPerTable,
      status: "PUBLISHED",
      emailEnabled: true,
    }));
  const eventId = event.id;

  await prisma.$transaction(async (tx) => {
    await tx.event.update({
      where: { id: eventId },
      data: { name: seed.name, timeZone: seed.timeZone, maxTables, seatsPerTable: seed.seatsPerTable },
    });
    let next = 1;
    for (const host of seed.hosts) {
      const { id: hostId } = await tx.host.upsert({
        where: { eventId_slug: { eventId, slug: host.slug } },
        create: { id: randomUUID(), eventId, slug: host.slug, name: host.name, capacity: host.tables * seed.seatsPerTable },
        update: { name: host.name, capacity: host.tables * seed.seatsPerTable },
        select: { id: true },
      });
      for (let i = 0; i < host.tables; i++, next++) {
        const data = { capacity: seed.seatsPerTable, hostId };
        await tx.table.upsert({
          where: { eventId_number: { eventId, number: next } },
          create: { eventId, number: next, ...data },
          update: data,
        });
      }
    }

    const firstHost = await tx.host.findUniqueOrThrow({
      where: { eventId_slug: { eventId, slug: seed.hosts[0].slug } },
      select: { id: true },
    });
    for (const name of seed.guests) {
      const normalizedName = normalizeName(name);
      await tx.guest.upsert({
        where: { eventId_normalizedName: { eventId, normalizedName } },
        create: { eventId, name, normalizedName, email: "guest@example.com", invitedBy: firstHost.id },
        update: {},
      });
    }
  });
  console.log(`Seeded ${seed.name} (/${seed.slug}): ${seed.hosts.length} hosts, ${maxTables} tables of ${seed.seatsPerTable}.`);
}

async function main() {
  for (const seed of EVENTS) await seedEvent(seed);
}

main()
  .then(seedAdmin)
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
