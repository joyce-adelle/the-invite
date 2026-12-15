"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getEventAccess } from "@/lib/admin-session";
import {
  lookupPhysicalTable,
  recordPhysicalArrivals,
  undoPhysicalArrival,
  type LookupResult,
  type RecordResult,
  type UndoResult,
} from "@/lib/data/physical-check-in";
import { eventAllowsWrites, eventNotEditableReason, type EventAccess } from "@/lib/event-access";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { isEventSlug } from "@/lib/validation/event";

// Counting in guests with printed cards, for the event at the address each
// action is given. Public POST endpoints, so each checks, before anything else,
// for an active person who works at THAT event (any role); the person recorded
// is the one in that verified session, never the browser's say. Looking a
// table up is a read, so it works for an ended event; recording and undoing
// need an event that can still be changed.

type Failure = { outcome: "unauthorized" } | { outcome: "invalid"; message: string } | { outcome: "error"; message: string };

const hostIdSchema = z.string().min(1).max(64);
const tableSchema = z.number().int().positive().max(100_000);
const countSchema = z.number().int().min(1).max(100);
const GENERIC_ERROR = "We couldn't record that. Nothing was saved, so please try again.";

/** Who is asking, in the event at this address, or why they can't. */
async function whoAsks(slug: unknown, write: boolean): Promise<{ access: EventAccess } | { failure: Failure }> {
  const access = isEventSlug(slug) ? await getEventAccess(slug, EVENT_ROLE.CHECK_IN) : null;
  if (!access) return { failure: { outcome: "unauthorized" } };
  if (write && !eventAllowsWrites(access.event, access.user)) {
    return { failure: { outcome: "error", message: eventNotEditableReason(access.event) } };
  }
  return { access };
}

async function guarded<T>(operation: () => Promise<T>): Promise<T | Failure> {
  try {
    return await operation();
  } catch (error) {
    console.error("Physical check-in failed", error instanceof Error ? error.name : "unknown error");
    return { outcome: "error", message: GENERIC_ERROR };
  }
}

/** Is this table the host's, and does it use printed cards? Shows its count so far. */
export async function lookupPhysicalTableAction(
  slug: string,
  hostId: string,
  tableNumber: number,
): Promise<LookupResult | Failure> {
  const who = await whoAsks(slug, false);
  if ("failure" in who) return who.failure;
  const host = hostIdSchema.safeParse(hostId);
  const table = tableSchema.safeParse(tableNumber);
  if (!host.success || !table.success) return { outcome: "invalid", message: "Choose the host and enter the table number on the card." };
  return guarded(() => lookupPhysicalTable(who.access.event.id, host.data, table.data));
}

/** Records that `count` more printed-card guests arrived for this table. */
export async function recordPhysicalArrivalsAction(
  slug: string,
  hostId: string,
  tableNumber: number,
  count: number,
): Promise<RecordResult | Failure> {
  const who = await whoAsks(slug, true);
  if ("failure" in who) return who.failure;
  const host = hostIdSchema.safeParse(hostId);
  const table = tableSchema.safeParse(tableNumber);
  const many = countSchema.safeParse(count);
  if (!host.success || !table.success || !many.success) {
    return { outcome: "invalid", message: "Enter how many guests arrived, at least 1." };
  }
  return guarded(async () => {
    const { event, user } = who.access;
    const result = await recordPhysicalArrivals(event.id, host.data, table.data, many.data, user.id);
    if (result.outcome === "recorded") revalidatePath(routes.checkInProgress(event.slug));
    return result;
  });
}

/** Undoes one entry that was a mistake. */
export async function undoPhysicalArrivalAction(slug: string, id: string): Promise<UndoResult | Failure> {
  const who = await whoAsks(slug, true);
  if ("failure" in who) return who.failure;
  const entry = z.uuid().safeParse(id);
  if (!entry.success) return { outcome: "not-found" };
  return guarded(async () => {
    const { event, user } = who.access;
    const result = await undoPhysicalArrival(event.id, entry.data, user.id);
    if (result.outcome === "undone") revalidatePath(routes.checkInProgress(event.slug));
    return result;
  });
}
