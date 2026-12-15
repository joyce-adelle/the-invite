"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireEventWrite } from "@/lib/session";
import {
  assignTable,
  createHost,
  deleteHost,
  HostManagementError,
  renameHost,
  setHostAcceptingRequests,
  updateEventSettings,
} from "@/lib/data/host-management";
import { isGuestError } from "@/lib/data/errors";
import { setTableCardType } from "@/lib/data/guests";
import type { Event } from "@/lib/generated/prisma/client";
import { AccessCardType } from "@/lib/generated/prisma/enums";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";

// Host and table management (/manage/hosts), for the event's owners only. Server
// actions are public POST endpoints, so each one checks for a signed-in, active
// owner of the event itself before
// anything else, and validates its input. The rules live in
// lib/data/host-management.ts.

export type HostActionResult =
  | { ok: true; message: string; hostId?: string }
  | { ok: false; message: string };

const hostIdSchema = z.string().min(1).max(64);
const tableSchema = z.number().int().positive();
const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

/** The event an owner may change, or the reason they can't (shown as a failed result). */
async function gate(slug: unknown): Promise<{ event: Event } | { refused: HostActionResult }> {
  const result = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.OWNER);
  return "refused" in result
    ? { refused: { ok: false, message: result.refused } }
    : { event: result.access.event };
}

async function settle(
  event: Event,
  operation: () => Promise<{ message: string; hostId?: string }>,
): Promise<HostActionResult> {
  try {
    const result = await operation();
    // The dashboard's capacity cards, the public page and every host page can change.
    revalidatePath(routes.manage(event.slug), "layout");
    revalidatePath(routes.event(event.slug), "layout");
    return { ok: true, ...result };
  } catch (error) {
    revalidatePath(routes.manage(event.slug), "layout");
    if (error instanceof HostManagementError || isGuestError(error)) return { ok: false, message: error.message };
    console.error("Host action failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

export async function createHostAction(slug: string, name: string): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const host = await createHost(eventId, name);
    return { message: `${host.name} was added. Give it some tables to seat its guests.`, hostId: host.id };
  });
}

export async function renameHostAction(slug: string, id: string, name: string): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  const hostId = hostIdSchema.safeParse(id);
  if (!hostId.success) return { ok: false, message: "That host could not be found." };
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const host = await renameHost(eventId, hostId.data, name);
    return {
      message: host.changed ? `Renamed to ${host.name}. Cards made from now on show the new name.` : "The name is unchanged.",
    };
  });
}

export async function setHostAcceptingRequestsAction(slug: string, id: string, accepting: boolean): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  const hostId = hostIdSchema.safeParse(id);
  if (!hostId.success || typeof accepting !== "boolean") return { ok: false, message: "That host could not be found." };
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const { name } = await setHostAcceptingRequests(eventId, hostId.data, accepting);
    return {
      message: accepting
        ? `${name} is on the public page and taking requests again.`
        : `${name} is hidden from the public page. Its guests and tables are kept.`,
    };
  });
}

export async function deleteHostAction(slug: string, id: string): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  const hostId = hostIdSchema.safeParse(id);
  if (!hostId.success) return { ok: false, message: "That host could not be found." };
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const { name } = await deleteHost(eventId, hostId.data);
    return { message: `${name} was deleted.` };
  });
}

/** Gives a table to a host, or with null, to nobody. */
export async function assignTableAction(slug: string, tableNumber: number, hostId: string | null): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  const table = tableSchema.safeParse(tableNumber);
  const host = hostId === null ? { success: true as const, data: null } : hostIdSchema.safeParse(hostId);
  if (!table.success || !host.success) return { ok: false, message: "Choose a valid table and host." };
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const { to, changed } = await assignTable(eventId, table.data, host.data);
    if (!changed) return { message: `Table ${table.data} is already there.` };
    return { message: to ? `Table ${table.data} now belongs to ${to}.` : `Table ${table.data} is now unassigned.` };
  });
}

export async function setTableTypeAction(slug: string, tableNumber: number, cardType: string): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  const table = tableSchema.safeParse(tableNumber);
  const type = z.enum(AccessCardType).safeParse(cardType);
  if (!table.success || !type.success) return { ok: false, message: "Choose a valid table and card type." };
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const { changed } = await setTableCardType(eventId, table.data, type.data);
    const kind = type.data === AccessCardType.PHYSICAL ? "physical" : "digital";
    return { message: changed ? `Table ${table.data} now uses ${kind} cards.` : `Table ${table.data} already uses ${kind} cards.` };
  });
}

export async function updateEventSettingsAction(slug: string, input: { maxTables: number; seatsPerTable: number }): Promise<HostActionResult> {
  const checked = await gate(slug);
  if ("refused" in checked) return checked.refused;
  return settle(checked.event, async () => {
    const eventId = checked.event.id;
    const settings = await updateEventSettings(eventId, {
      maxTables: input?.maxTables,
      seatsPerTable: input?.seatsPerTable,
    });
    return { message: `There are now ${settings.maxTables} tables of ${settings.seatsPerTable} seats.` };
  });
}
