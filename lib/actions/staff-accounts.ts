"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { requireEventWrite } from "@/lib/session";
import type { Event } from "@/lib/generated/prisma/client";
import { EVENT_ROLE, type CreatableRole, type EventRole } from "@/lib/roles";
import { routes } from "@/lib/routes";
import {
  createStaffAccount,
  resetStaffAccountPassword,
  setStaffAccountDisabled,
  StaffAccountError,
} from "@/lib/staff-accounts";
import { parseNewAccount, parsePassword, type AccountFieldErrors } from "@/lib/validation/account";

// Staff account management, for one event. Server actions are public POST
// endpoints, so each one takes the event's address, checks for a signed-in,
// active manager (or owner) of THAT event that can still be changed, and
// validates its input, before anything else. A check-in account calling these
// is redirected, and lib/staff-accounts.ts checks the caller's role in the event again.

export type StaffAccountActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: AccountFieldErrors };

const idSchema = z.string().min(1).max(64);
const NOT_FOUND = "That account could not be found.";
const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

const ROLE_NAME: Record<CreatableRole, string> = { [EVENT_ROLE.MANAGER]: "Manager", [EVENT_ROLE.CHECK_IN]: "Check-in account" };

/** The event the caller may change as this role, or the reason they can't (shown as a failed result). */
async function gate(
  slug: unknown,
  min: EventRole,
): Promise<{ event: Event } | { refused: StaffAccountActionResult }> {
  const result = await requireEventWrite(typeof slug === "string" ? slug : "", min);
  return "refused" in result
    ? { refused: { ok: false, message: result.refused } }
    : { event: result.access.event };
}

async function settle(event: Event, operation: () => Promise<string>): Promise<StaffAccountActionResult> {
  const page = routes.manageAccounts(event.slug);
  try {
    const message = await operation();
    revalidatePath(page);
    return { ok: true, message };
  } catch (error) {
    revalidatePath(page);
    if (error instanceof StaffAccountError) {
      return {
        ok: false,
        message: error.message,
        ...(error.code === "USERNAME_TAKEN" && { fieldErrors: { username: error.message } }),
      };
    }
    console.error("Staff account action failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }
}

async function create(
  event: Event,
  role: CreatableRole,
  input: { username: string; password: string },
): Promise<StaffAccountActionResult> {
  const parsed = parseNewAccount({ username: input?.username, password: input?.password });
  if (!parsed.success) {
    return { ok: false, message: "Please check the highlighted fields.", fieldErrors: parsed.fieldErrors };
  }
  return settle(event, async () => {
    const account = await createStaffAccount(await headers(), event, parsed.data, role);
    return `${ROLE_NAME[role]} "${account.username}" was created. They can sign in now.`;
  });
}

/** Makes a check-in account. */
export async function createCheckInUserAction(
  slug: string,
  input: { username: string; password: string },
): Promise<StaffAccountActionResult> {
  const checked = await gate(slug, EVENT_ROLE.MANAGER);
  if ("refused" in checked) return checked.refused;
  return create(checked.event, EVENT_ROLE.CHECK_IN, input);
}

/** Makes another manager. Only an owner can (checked again in lib/staff-accounts.ts). */
export async function createManagerUserAction(
  slug: string,
  input: { username: string; password: string },
): Promise<StaffAccountActionResult> {
  const checked = await gate(slug, EVENT_ROLE.OWNER);
  if ("refused" in checked) return checked.refused;
  return create(checked.event, EVENT_ROLE.MANAGER, input);
}

/**
 * Disables or re-enables a staff account: a check-in account for any manager, an
 * manager only for an owner, an owner or your own account never.
 */
export async function setStaffAccountDisabledAction(
  slug: string,
  id: string,
  disabled: boolean,
): Promise<StaffAccountActionResult> {
  const checked = await gate(slug, EVENT_ROLE.MANAGER);
  if ("refused" in checked) return checked.refused;
  const { event } = checked;

  const userId = idSchema.safeParse(id);
  if (!userId.success || typeof disabled !== "boolean") return { ok: false, message: NOT_FOUND };
  return settle(event, async () => {
    const account = await setStaffAccountDisabled(await headers(), event, userId.data, disabled);
    return disabled
      ? `"${account.username}" is disabled and has been signed out everywhere.`
      : `"${account.username}" can sign in again.`;
  });
}

/** Gives a staff account a new password, under the same rules as disabling. */
export async function resetStaffAccountPasswordAction(
  slug: string,
  id: string,
  password: string,
): Promise<StaffAccountActionResult> {
  const checked = await gate(slug, EVENT_ROLE.MANAGER);
  if ("refused" in checked) return checked.refused;
  const { event } = checked;

  const userId = idSchema.safeParse(id);
  if (!userId.success) return { ok: false, message: NOT_FOUND };
  const parsed = parsePassword(password);
  if (!parsed.success) return { ok: false, message: parsed.error, fieldErrors: { password: parsed.error } };
  return settle(event, async () => {
    const account = await resetStaffAccountPassword(await headers(), event, userId.data, parsed.data);
    return `"${account.username}" has a new password and has been signed out everywhere.`;
  });
}
