"use server";

import { revalidatePath } from "next/cache";

import { getDesign, isDesignKey } from "@/config/designs";
import { requestPublish, updateEventDesign, updateEventDetails, updateEventLook, withdrawPublishRequest } from "@/lib/data/events";
import { parseCardLook, type CardLookField } from "@/lib/validation/card-look";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { requireEventWrite } from "@/lib/session";
import { eventDetailsSchema } from "@/lib/validation/event";

// An event's own details (/manage/<address>/settings), for its owners. Server
// actions are public POST endpoints, so this checks for a signed-in, active
// owner of the event, and that the event can be changed, before it reads
// anything the browser sent. Only the four details in `eventDetailsSchema` (and,
// in its own action, the card design) are ever saved: the address, status,
// email switch and tables are not an owner's to change here.

export type EventDetailsField = "name" | "timeZone" | "venue" | "colourOfTheDay";

export type EventDetailsResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Partial<Record<EventDetailsField, string>> };

const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

export async function updateEventDetailsAction(slug: string, input: unknown): Promise<EventDetailsResult> {
  const checked = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.OWNER);
  if ("refused" in checked) return { ok: false, message: checked.refused };
  const { event } = checked.access;

  const parsed = eventDetailsSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<EventDetailsField, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as EventDetailsField | undefined;
      if (field && !(field in fieldErrors)) fieldErrors[field] = issue.message;
    }
    return { ok: false, message: "Please check the details marked below.", fieldErrors };
  }

  try {
    const saved = await updateEventDetails(event.id, parsed.data);
    if (!saved) return { ok: false, message: "That event could not be found." };
  } catch (error) {
    console.error("Saving an event's details failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }

  // The name is in every page's header, and the public pages and cards show the details.
  revalidatePath(routes.manage(event.slug), "layout");
  revalidatePath(routes.event(event.slug), "layout");
  return { ok: true, message: "Your event's details were saved." };
}

export type EventDesignResult = { ok: true; message: string } | { ok: false; message: string };

/** Chooses which card design the event prints on. Only cards made from now on use it. */
export async function updateEventDesignAction(slug: string, designKey: unknown): Promise<EventDesignResult> {
  const checked = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.OWNER);
  if ("refused" in checked) return { ok: false, message: checked.refused };
  const { event } = checked.access;

  if (!isDesignKey(designKey)) return { ok: false, message: "Please choose one of the designs shown." };

  try {
    const saved = await updateEventDesign(event.id, designKey);
    if (!saved) return { ok: false, message: "That event could not be found." };
  } catch (error) {
    console.error("Saving an event's design failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }

  revalidatePath(routes.manage(event.slug), "layout");
  return { ok: true, message: "Your card design was saved. Cards made from now on use it." };
}

export type EventLookResult = { ok: true; message: string } | { ok: false; message: string; fieldErrors?: Partial<Record<CardLookField, string>> };

/** Saves the card's front lines and colour, as far as the event's design offers them. */
export async function updateEventLookAction(slug: string, input: unknown): Promise<EventLookResult> {
  const checked = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.OWNER);
  if ("refused" in checked) return { ok: false, message: checked.refused };
  const { event } = checked.access;

  const parsed = parseCardLook(getDesign(event.designKey).design, input);
  if (!parsed.success) return { ok: false, message: "Please check the details marked below.", fieldErrors: parsed.fieldErrors };

  try {
    const saved = await updateEventLook(event.id, parsed.data);
    if (!saved) return { ok: false, message: "That event could not be found." };
  } catch (error) {
    console.error("Saving an event's card look failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.manage(event.slug), "layout");
  return { ok: true, message: "Your card was saved." };
}

export type PublishRequestResult = { ok: true; message: string } | { ok: false; message: string };

/** The owner asks the platform Admin to publish their draft (or, with `withdraw`, takes it back). */
export async function requestPublishAction(slug: string, withdraw = false): Promise<PublishRequestResult> {
  const checked = await requireEventWrite(typeof slug === "string" ? slug : "", EVENT_ROLE.OWNER);
  if ("refused" in checked) return { ok: false, message: checked.refused };
  const { event } = checked.access;
  if (event.status !== "DRAFT") return { ok: false, message: "This event is already published." };

  try {
    const done = withdraw === true ? await withdrawPublishRequest(event.id) : await requestPublish(event.id);
    if (!done) return { ok: false, message: withdraw === true ? "There was no request to take back." : "This event can't be sent for publishing." };
  } catch (error) {
    console.error("Asking to publish failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.manage(event.slug), "layout");
  return {
    ok: true,
    message:
      withdraw === true
        ? "Your request was taken back. Ask again when you're ready."
        : "Sent. We'll publish your event once we've had a look, and it will open to guests then.",
  };
}
