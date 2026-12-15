// Opens, ends or reopens an event:
//
//   npm run event:status -- <address> draft|published|archived
//
//   published   live: guests can request invitations, staff can make changes
//   archived    over: read-only for everyone, and the guest pages say it has ended
//   draft       not shown to the public; only a platform super admin can change it
//
// It uses DATABASE_URL, and takes effect at once.

import { EVENT_STATUSES, parseStatus } from "../lib/event-status";
import { setEventStatus } from "../lib/data/events";
import { prisma } from "../lib/prisma";

async function main() {
  const [slug, word] = process.argv.slice(2);
  const status = parseStatus(word);
  if (!slug || !status) throw new Error(`Usage: npm run event:status -- <address> ${EVENT_STATUSES.map((s) => s.toLowerCase()).join("|")}`);

  const event = await setEventStatus(slug, status);
  if (!event) throw new Error(`There is no event at "${slug}".`);
  console.log(`"${event.name}" (${event.slug}) is now ${event.status.toLowerCase()}.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
