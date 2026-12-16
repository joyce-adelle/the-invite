import "server-only";

import { createGuestAccessCard } from "@/lib/access-card";
import type { ZipEntry } from "@/lib/zip";
import { safeFileName } from "@/lib/zip";
import type { Guest } from "@/types/guest";

// The files of an event's "download all cards" ZIP (app/manage/[slug]/cards).

/** Cards made at once. A few at a time is faster, and still only a few cards in memory. */
const AT_ONCE = 4;

type EventCardInfo = { maxTables: number; venue: string | null; colourOfTheDay: string | null; designKey: string | null };
type MakeCard = (guest: Guest, event: EventCardInfo) => Promise<Uint8Array>;

/** One PDF per guest, named so a folder sorts by table: "Table 03 - Tunde Bakare.pdf". */
export async function* cardFiles(
  guests: Guest[],
  event: EventCardInfo,
  makeCard: MakeCard = createGuestAccessCard,
): AsyncGenerator<ZipEntry> {
  const digits = String(event.maxTables).length;
  const taken = new Set<string>();
  const failed: Guest[] = [];

  const nameFor = (guest: Guest) => {
    const base = `Table ${String(guest.tableNumber).padStart(digits, "0")} - ${safeFileName(guest.name, "Guest")}`;
    let name = `${base}.pdf`;
    // Two guests can share a name (a manager may add them): keep both, numbered.
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n}).pdf`;
    taken.add(name.toLowerCase());
    return name;
  };

  const start = (guest: Guest) =>
    makeCard(guest, event).then(
      (pdf) => ({ guest, pdf }),
      (error) => {
        console.error(`Generating the access card for guest ${guest.id} failed`, error);
        return { guest, pdf: null };
      },
    );

  const pending: ReturnType<typeof start>[] = [];
  let next = 0;
  while (next < guests.length || pending.length > 0) {
    while (next < guests.length && pending.length < AT_ONCE) pending.push(start(guests[next++]));
    const { guest, pdf } = await pending.shift()!;
    if (pdf) yield { name: nameFor(guest), data: pdf };
    else failed.push(guest);
  }

  // Nothing could be made (the font, the template or the database is unavailable): an error,
  // so the download fails and says so, instead of looking like a ZIP with only a note in it.
  if (guests.length > 0 && failed.length === guests.length) throw new Error("No access card could be made.");

  if (failed.length > 0) {
    const lines = failed.map((guest) => `${guest.name} (table ${guest.tableNumber})`);
    yield {
      name: "CARDS-THAT-FAILED.txt",
      data: new TextEncoder().encode(
        `These ${failed.length} guests' cards couldn't be made, so they aren't in this folder.\n` +
          `Download them one by one from the guest list, or try this download again.\n\n${lines.join("\n")}\n`,
      ),
    };
  }
}
