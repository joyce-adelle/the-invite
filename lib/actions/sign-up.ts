"use server";

import { headers } from "next/headers";
import { redirect, RedirectType } from "next/navigation";

import { routes } from "@/lib/routes";

import { auth } from "@/lib/auth";
import { findUsableInvite } from "@/lib/invites";
import { InviteGoneError, NameTakenError, signUpEventOwner } from "@/lib/sign-up";
import { staffUsername } from "@/lib/validation/account";
import { INVITE_GONE, NAME_TAKEN, signUpSchema, type SignUpField } from "@/lib/validation/sign-up";

// Signing up: a new event and its owner (lib/sign-up.ts), from an invite link. A
// server action is a public POST endpoint, so every rule is checked here: the
// invite token is the only way in, and a used, cancelled, expired or made-up one
// gets the same answer.

export type SignUpResult =
  /** `signedIn` is false when the account was made but signing in failed: they sign in at the event's page. */
  | { ok: true; slug: string; eventName: string; signedIn: boolean }
  | { ok: false; message: string; fieldErrors?: Partial<Record<SignUpField, string>> };

const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

export async function signUpAction(inviteToken: unknown, input: unknown): Promise<SignUpResult> {
  const invite = await findUsableInvite(inviteToken);
  if (!invite) return { ok: false, message: INVITE_GONE };

  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<SignUpField, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as SignUpField | undefined;
      if (field && !(field in fieldErrors)) fieldErrors[field] = issue.message;
    }
    return { ok: false, message: "Please check the details marked below.", fieldErrors };
  }

  let slug: string;
  let eventName: string;
  try {
    const { event } = await signUpEventOwner(parsed.data, invite);
    slug = event.slug;
    eventName = event.name;
  } catch (error) {
    if (error instanceof InviteGoneError) return { ok: false, message: INVITE_GONE };
    if (error instanceof NameTakenError) return { ok: false, message: NAME_TAKEN, fieldErrors: { eventName: NAME_TAKEN } };
    console.error("Signing up failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, message: GENERIC_ERROR };
  }

  // Signed in straight away, as the event's owner, in place of anyone signed in
  // before on this browser; the session cookie goes out with this response.
  let signedIn = true;
  try {
    await auth.api.signInUsername({
      body: { username: staffUsername(slug, parsed.data.username), password: parsed.data.password },
      headers: await headers(),
    });
  } catch (error) {
    signedIn = false;
    console.error("Signing in a new owner failed", error instanceof Error ? error.name : "unknown error");
  }
  // Signed in: on to the event's setup, which welcomes them with the links to keep.
  // (Signing in reloads this page, which can't see the new session yet, so the
  // welcome lives on a page that is opened with it.)
  // Replacing the sign-up page in the history, so Back doesn't land on the used link.
  if (signedIn) redirect(routes.manageWelcome(slug), RedirectType.replace);
  return { ok: true, slug, eventName, signedIn };
}
