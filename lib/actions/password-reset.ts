"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { redirect, RedirectType } from "next/navigation";

import { auth } from "@/lib/auth";
import { allow, clientAddress } from "@/lib/rate-limit";
import { requestResetCode, resetWithCode } from "@/lib/password-reset";
import { routes } from "@/lib/routes";
import { parsePassword, staffUsername, usernameSchema } from "@/lib/validation/account";
import { isEventSlug } from "@/lib/validation/event";
import { CODE_REFUSED, CODE_SENT, isResetCode } from "@/lib/validation/password-reset";

// Forgotten passwords, for an event's owner (lib/password-reset.ts). Public
// endpoints: nobody is signed in. Asking for a code always gets the same answer,
// so nothing says which usernames exist or who is an owner; a code that can't be
// used always gets the same refusal.

export type ResetRequestResult = { ok: true; message: string } | { ok: false; message: string };

/** Per address (IP): a few code requests and resets, on top of the per-account limits. */
const REQUESTS_PER_IP = { limit: 10, windowMs: 15 * 60 * 1000 };
const RESETS_PER_IP = { limit: 20, windowMs: 15 * 60 * 1000 };
const SLOW_DOWN = "Too many tries from here. Please wait a few minutes and try again.";

export async function requestResetCodeAction(slug: unknown, username: unknown): Promise<ResetRequestResult> {
  const name = usernameSchema.safeParse(username);
  if (!isEventSlug(slug) || !name.success) return { ok: false, message: "Please enter your username." };
  if (!allow(`reset-request:${clientAddress(await headers())}`, REQUESTS_PER_IP.limit, REQUESTS_PER_IP.windowMs)) {
    return { ok: false, message: SLOW_DOWN };
  }
  // After the answer is sent, so how long it takes says nothing about whether a code went.
  after(async () => {
    try {
      await requestResetCode(slug, name.data);
    } catch (error) {
      console.error("Asking for a reset code failed", error instanceof Error ? error.name : "unknown error");
    }
  });
  return { ok: true, message: CODE_SENT };
}

export type ResetResult = { ok: false; message: string; field?: "code" | "password" };

/** Sets the new password with the code, then signs them in and sends them to their event. */
export async function resetPasswordAction(slug: unknown, username: unknown, code: unknown, password: unknown): Promise<ResetResult> {
  const name = usernameSchema.safeParse(username);
  if (!isEventSlug(slug) || !name.success) return { ok: false, message: CODE_REFUSED };
  if (!isResetCode(code)) return { ok: false, message: "Enter the 6-digit code from the email.", field: "code" };
  const parsed = parsePassword(password);
  if (!parsed.success) return { ok: false, message: parsed.error, field: "password" };
  if (!allow(`reset-try:${clientAddress(await headers())}`, RESETS_PER_IP.limit, RESETS_PER_IP.windowMs)) return { ok: false, message: SLOW_DOWN };

  let done = false;
  try {
    done = (await resetWithCode(slug, name.data, code.trim(), parsed.data)).ok;
  } catch (error) {
    console.error("Resetting a password failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: "Something went wrong on our side. Please try again." };
  }
  if (!done) return { ok: false, message: CODE_REFUSED, field: "code" };

  try {
    await auth.api.signInUsername({ body: { username: staffUsername(slug, name.data), password: parsed.data }, headers: await headers() });
  } catch {
    // Reset, but not signed in: they sign in with the new password.
    redirect(routes.login({ event: slug }), RedirectType.replace);
  }
  redirect(routes.manage(slug), RedirectType.replace);
}
