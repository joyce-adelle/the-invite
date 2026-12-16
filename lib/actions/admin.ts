"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { approvePublish, declinePublish, type DecisionOutcome } from "@/lib/data/events";
import {
  changeEventStatus,
  deleteOldDraft,
  resetOwnerPassword,
  setEventEmail,
  setOwnerDisabled,
  STATUS_CHANGES,
  type ChangeOutcome,
  type StatusChange,
} from "@/lib/data/platform";
import { cancelInvite, createInvite, deleteInvite, hasPendingInvite, resendInvite } from "@/lib/invites";
import { addAdmin, PlatformAdminError, resetAdminPassword, setAdminDisabled } from "@/lib/data/platform-admins";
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
const decisionSchema = z.object({ eventId: z.uuid(), seen: z.iso.datetime() });
const CHANGED = "This event changed since you looked at it. Please look again before deciding.";
const RELOAD = "That couldn't be done. Please reload the page and try again.";
const NOT_ALLOWED_NOW = "That doesn't apply to this event as it is now.";
const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

/**
 * Publishes a draft whose owner asked for it, as the Admin saw it: `seen` is
 * the event's `updatedAt` on the page they looked at (lib/data/events.ts).
 */
export async function approvePublishAction(eventId: unknown, seen: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = decisionSchema.safeParse({ eventId, seen });
  if (!parsed.success) return { ok: false, message: GONE };
  return settle(() => approvePublish({ eventId: parsed.data.eventId, seen: new Date(parsed.data.seen) }), "Published. Guests can now open it.");
}

async function settle(decide: () => Promise<DecisionOutcome | ChangeOutcome>, done: string): Promise<AdminResult> {
  let outcome: DecisionOutcome | ChangeOutcome;
  try {
    outcome = await decide();
  } catch (error) {
    console.error("Deciding on an event failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  if (outcome === "changed") return { ok: false, message: CHANGED };
  if (outcome === "gone") return { ok: false, message: GONE };
  if (outcome === "not-allowed") return { ok: false, message: NOT_ALLOWED_NOW };
  revalidatePath(routes.adminHome, "layout");
  // A change of status shows on every side of the event: its staff, its guests and its door.
  revalidatePath(routes.manage(outcome.slug), "layout");
  revalidatePath(routes.event(outcome.slug), "layout");
  revalidatePath(routes.checkIn(outcome.slug), "layout");
  return { ok: true, message: done };
}

/** Turns a request down with a note the owner will see; the event stays a draft. */
export async function declinePublishAction(eventId: unknown, seen: unknown, note: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = decisionSchema.safeParse({ eventId, seen });
  if (!parsed.success) return { ok: false, message: GONE };
  const text = typeof note === "string" ? oneLine(note) : "";
  if (!text) return { ok: false, message: "Please say why, so the owner knows what to change." };
  if (Array.from(text).length > PUBLISH_NOTE_MAX) return { ok: false, message: `That's too long: at most ${PUBLISH_NOTE_MAX} characters.` };
  return settle(() => declinePublish({ eventId: parsed.data.eventId, seen: new Date(parsed.data.seen) }, text), "Declined. The owner will see your note.");
}

// --- Events and their owners (7a) ---

const MESSAGES: Record<StatusChange, string> = {
  publish: "Published. Guests can now open it.",
  end: "Ended. Its pages are read-only now.",
};

/** Publishes (a draft or an ended event) or ends (a live one) an event, as the Admin saw it. */
export async function changeEventStatusAction(eventId: unknown, seen: unknown, change: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = decisionSchema.safeParse({ eventId, seen });
  if (!parsed.success || typeof change !== "string" || !Object.hasOwn(STATUS_CHANGES, change)) return { ok: false, message: RELOAD };
  return settle(() => changeEventStatus({ eventId: parsed.data.eventId, seen: new Date(parsed.data.seen) }, change as StatusChange), MESSAGES[change as StatusChange]);
}

/** Turns emailing cards to guests on or off (stage 6 will make it something owners buy). */
export async function setEventEmailAction(eventId: unknown, seen: unknown, on: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = decisionSchema.safeParse({ eventId, seen });
  if (!parsed.success || typeof on !== "boolean") return { ok: false, message: RELOAD };
  return settle(
    () => setEventEmail({ eventId: parsed.data.eventId, seen: new Date(parsed.data.seen) }, on),
    on ? "Cards will be emailed to guests when they're approved." : "Cards won't be emailed: the owner downloads and shares them.",
  );
}

const ownerSchema = z.object({ eventId: z.uuid(), userId: z.string().min(1).max(64) });
const NOT_AN_OWNER = "That account isn't an owner of this event (or is an Admin).";

export type ResetResult = { ok: true; message: string; password: string } | { ok: false; message: string };

/** Gives an event's owner a new password, shown once for the Admin to pass on. */
export async function resetOwnerPasswordAction(eventId: unknown, userId: unknown): Promise<ResetResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = ownerSchema.safeParse({ eventId, userId });
  if (!parsed.success) return { ok: false, message: NOT_AN_OWNER };
  try {
    const password = await resetOwnerPassword(parsed.data.eventId, parsed.data.userId);
    if (!password) return { ok: false, message: NOT_AN_OWNER };
    return { ok: true, message: "Password reset. They've been signed out everywhere.", password };
  } catch (error) {
    console.error("Resetting an owner's password failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** Disables (signing them out everywhere) or re-enables an event's owner. */
export async function setOwnerDisabledAction(eventId: unknown, userId: unknown, disabled: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = ownerSchema.safeParse({ eventId, userId });
  if (!parsed.success || typeof disabled !== "boolean") return { ok: false, message: NOT_AN_OWNER };
  try {
    if (!(await setOwnerDisabled(parsed.data.eventId, parsed.data.userId, disabled))) return { ok: false, message: NOT_AN_OWNER };
  } catch (error) {
    console.error("Disabling an owner failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminHome, "layout");
  return { ok: true, message: disabled ? "Disabled and signed out everywhere." : "Enabled again." };
}

// --- Invites (7b) ---

const emailSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.email().max(254));

export type InviteResult = { ok: true; message: string; url: string; emailed: boolean } | { ok: false; message: string };

function sentMessage(emailed: boolean, email: string): string {
  return emailed ? `Invite emailed to ${email}.` : `The invite is made, but the email to ${email} couldn't be sent. Copy the link and send it yourself.`;
}

/** Invites someone to sign up and make an event: their email gets a single-use link (also returned, to copy). */
export async function sendInviteAction(email: unknown): Promise<InviteResult> {
  const admin = await getPlatformAdmin();
  if (!admin) return { ok: false, message: NOT_ALLOWED };
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, message: "Please enter a valid email address." };
  try {
    // One working link per address: a second would leave two live ones.
    if (await hasPendingInvite(parsed.data)) {
      return { ok: false, message: `${parsed.data} already has an invite that works. Use "Send again" on it below, or cancel it first.` };
    }
    const { url, emailed } = await createInvite(parsed.data, admin.user.id);
    revalidatePath(routes.adminInvites);
    return { ok: true, message: sentMessage(emailed, parsed.data), url, emailed };
  } catch (error) {
    console.error("Making an invite failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** Sends a pending invite again with a new link (the old one stops working). */
export async function resendInviteAction(id: unknown): Promise<InviteResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  if (!z.uuid().safeParse(id).success) return { ok: false, message: RELOAD };
  try {
    const sent = await resendInvite(id as string);
    if (!sent) return { ok: false, message: "That invite has been used or cancelled, so it can't be sent again." };
    revalidatePath(routes.adminInvites);
    return { ok: true, message: sentMessage(sent.emailed, sent.invite.email), url: sent.url, emailed: sent.emailed };
  } catch (error) {
    console.error("Resending an invite failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** Stops an unused invite's link working. */
export async function cancelInviteAction(id: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  if (!z.uuid().safeParse(id).success) return { ok: false, message: RELOAD };
  try {
    if (!(await cancelInvite(id as string))) return { ok: false, message: "That invite has already been used or cancelled." };
  } catch (error) {
    console.error("Cancelling an invite failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminInvites);
  return { ok: true, message: "Cancelled. The link no longer works." };
}

/** Deletes an invite that ran out or was cancelled. */
export async function deleteInviteAction(id: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  if (!z.uuid().safeParse(id).success) return { ok: false, message: RELOAD };
  try {
    if (!(await deleteInvite(id as string))) return { ok: false, message: "Only an invite that ran out or was cancelled can be deleted." };
  } catch (error) {
    console.error("Deleting an invite failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminInvites);
  return { ok: true, message: "Invite deleted." };
}

// --- Other Admins (7d) ---

export type PasswordResult = { ok: true; message: string; password: string } | { ok: false; message: string };

async function adminCall<R extends { ok: boolean; message: string }>(run: (meId: string) => Promise<R>): Promise<R | AdminResult> {
  const me = await getPlatformAdmin();
  if (!me) return { ok: false, message: NOT_ALLOWED };
  try {
    return await run(me.user.id);
  } catch (error) {
    if (error instanceof PlatformAdminError) return { ok: false, message: error.message };
    console.error("Changing an Admin failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** Adds a platform Admin with a first password, shown once. */
export async function addAdminAction(username: unknown): Promise<PasswordResult | AdminResult> {
  return adminCall(async () => {
    if (typeof username !== "string") return { ok: false, message: "Please enter a username." };
    const { password } = await addAdmin(username);
    revalidatePath(routes.adminAdmins);
    return { ok: true, message: `${username.trim()} is an Admin now. Pass on their password: it won't be shown again.`, password };
  });
}

/** A new password for an Admin, shown once; they're signed out everywhere. */
export async function resetAdminPasswordAction(id: unknown): Promise<PasswordResult | AdminResult> {
  return adminCall(async (meId) => {
    if (!z.uuid().safeParse(id).success) return { ok: false, message: RELOAD };
    const password = await resetAdminPassword(id as string, meId);
    if (!password) return { ok: false, message: "That account isn't an Admin." };
    return { ok: true, message: "Password reset. They've been signed out everywhere.", password };
  });
}

/** Disables or re-enables an Admin (never yourself, never the last one). */
export async function setAdminDisabledAction(id: unknown, disabled: unknown): Promise<AdminResult> {
  return adminCall(async (meId) => {
    if (!z.uuid().safeParse(id).success || typeof disabled !== "boolean") return { ok: false, message: RELOAD };
    await setAdminDisabled(id as string, disabled, meId);
    revalidatePath(routes.adminAdmins);
    return { ok: true, message: disabled ? "Disabled and signed out everywhere." : "Enabled again." };
  });
}

// --- Old drafts (7d) ---

/** Deletes a draft untouched for a month with no guests, as the Admin saw it. */
export async function deleteOldDraftAction(eventId: unknown, seen: unknown): Promise<AdminResult> {
  if (!(await getPlatformAdmin())) return { ok: false, message: NOT_ALLOWED };
  const parsed = decisionSchema.safeParse({ eventId, seen });
  if (!parsed.success) return { ok: false, message: RELOAD };
  try {
    const outcome = await deleteOldDraft({ eventId: parsed.data.eventId, seen: new Date(parsed.data.seen) });
    if (outcome === "changed") return { ok: false, message: "This draft changed (or got guests) since you looked, so it wasn't deleted." };
    if (outcome === "gone") return { ok: false, message: "That draft is already gone." };
  } catch (error) {
    console.error("Deleting a draft failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
  revalidatePath(routes.adminHome, "layout");
  return { ok: true, message: "Draft deleted. Its address is free again." };
}
