"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { approvePublish, declinePublish } from "@/lib/data/events";
import { routes } from "@/lib/routes";
import { getPlatformAdmin } from "@/lib/session";
import { oneLine } from "@/lib/validation/event";
import { PUBLISH_NOTE_MAX } from "@/lib/validation/card-look";

// The platform Admin's own actions (/admin). Server actions are public POST
// endpoints, so each checks for a signed-in, active platform Admin before
// reading anything it was sent. Anyone else is told only that it didn't work.

export type AdminResult = { ok: true; message: string } | { ok: false; message: string };

const NOT_ALLOWED = "That couldn't be done.";
const GONE = "That event isn't waiting any more: someone may have dealt with it already.";
const eventIdSchema = z.uuid();
const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

/** Publishes a draft whose owner asked for it. */
export async function approvePublishAction(eventId: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  if (!eventIdSchema.safeParse(eventId).success) return { ok: false, message: GONE };
  try {
    if (!(await approvePublish(eventId as string))) return { ok: false, message: GONE };
  } catch (error) {
    console.error("Approving an event failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminHome);
  return { ok: true, message: "Published. Guests can now open it." };
}

/** Turns a request down with a note the owner will see; the event stays a draft. */
export async function declinePublishAction(eventId: unknown, note: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  if (!eventIdSchema.safeParse(eventId).success) return { ok: false, message: GONE };
  const text = typeof note === "string" ? oneLine(note) : "";
  if (!text) return { ok: false, message: "Please say why, so the owner knows what to change." };
  if (Array.from(text).length > PUBLISH_NOTE_MAX) return { ok: false, message: `That's too long: at most ${PUBLISH_NOTE_MAX} characters.` };
  try {
    if (!(await declinePublish(eventId as string, text))) return { ok: false, message: GONE };
  } catch (error) {
    console.error("Declining an event failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminHome);
  return { ok: true, message: "Declined. The owner will see your note." };
}
