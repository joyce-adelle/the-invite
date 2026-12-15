// Makes an event (a draft, until it is published) with its tables, and
// optionally its first owner. Until organisers can make their own events, this
// is how one is made:
//
//   npm run event:create -- --name "Ada's 40th" --slug adas-40th --time-zone Europe/London \
//     --tables 20 --seats 10 --email --owner ada
//
//   --name, --slug, --time-zone, --tables, --seats   required
//   --email                                          cards are emailed to guests (off by default:
//                                                    managers download the cards and share them)
//   --owner <username>                               also makes an owner account for the event. Its
//                                                    password is OWNER_PASSWORD if set, otherwise a
//                                                    random one, printed once and never stored in clear.
//
// Then `npm run event:status -- <slug> published` opens it. It uses DATABASE_URL.

import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";

import { createEvent } from "../lib/data/events";
import { prisma } from "../lib/prisma";
import { EVENT_ROLE } from "../lib/roles";
import { routes } from "../lib/routes";
import { insertStaffAccount } from "../lib/staff-accounts";
import { parseNewAccount } from "../lib/validation/account";

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: "string" },
      slug: { type: "string" },
      "time-zone": { type: "string" },
      tables: { type: "string" },
      seats: { type: "string" },
      email: { type: "boolean", default: false },
      owner: { type: "string" },
    },
  });
  const missing = (["name", "slug", "time-zone", "tables", "seats"] as const).filter((key) => !values[key]);
  if (missing.length > 0) throw new Error(`Missing: ${missing.map((m) => `--${m}`).join(", ")}. See the top of prisma/event-create.ts.`);

  // Checked before anything is written, so a bad owner doesn't leave a half-made event.
  const password = process.env.OWNER_PASSWORD || randomBytes(12).toString("base64url");
  const owner = values.owner ? parseNewAccount({ username: values.owner, password }) : null;
  if (owner && !owner.success) {
    throw new Error(`The owner's username or password isn't valid: ${Object.values(owner.fieldErrors).join(" ")}`);
  }

  const event = await createEvent({
    slug: values.slug!,
    name: values.name!,
    timeZone: values["time-zone"]!,
    maxTables: Number(values.tables),
    seatsPerTable: Number(values.seats),
    emailEnabled: values.email,
  });
  console.log(`Made "${event.name}" as a draft: ${event.maxTables} tables of ${event.seatsPerTable}, cards ${event.emailEnabled ? "emailed" : "downloaded, not emailed"}.`);

  if (owner?.success) {
    try {
      await insertStaffAccount(prisma, event, owner.data, EVENT_ROLE.OWNER);
    } catch (error) {
      // Don't leave a draft with no owner behind: a rerun would be refused ("already an event").
      await prisma.table.deleteMany({ where: { eventId: event.id } });
      await prisma.event.delete({ where: { id: event.id } });
      throw new Error(`Couldn't make the owner, so the event was not kept: ${error instanceof Error ? error.message : error}`);
    }
    console.log(`Made owner "${owner.data.username}" (signs in as ${event.slug}:${owner.data.username.toLowerCase()}).`);
    if (!process.env.OWNER_PASSWORD) console.log(`Password (shown once): ${password}`);
  }
  console.log(`Staff sign in at ${routes.login({ event: event.slug })}; guests at ${routes.event(event.slug)} once it is published:`);
  console.log(`  npm run event:status -- ${event.slug} published`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
