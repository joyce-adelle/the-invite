"use server";

import { headers } from "next/headers";

import { auth } from "@/lib/auth";
import { CantSignUpError, NameTakenError, signUpEventOwner, TooManySignUpsError } from "@/lib/sign-up";
import { staffUsername } from "@/lib/validation/account";
import { CANT_SIGN_UP, NAME_TAKEN, signUpSchema, type SignUpField } from "@/lib/validation/sign-up";

// Signing up: a new event and its owner (lib/sign-up.ts). A server action is a
// public POST endpoint, so every rule is checked here. An email that isn't on the
// beta's list and sign-up being closed get the same answer, so the page doesn't
// say which addresses are listed.

export type SignUpResult =
  /** `signedIn` is false when the account was made but signing in failed: they sign in at the event's page. */
  | { ok: true; slug: string; eventName: string; signedIn: boolean }
  | { ok: false; message: string; fieldErrors?: Partial<Record<SignUpField, string>> };

const GENERIC_ERROR = "Something went wrong on our side. Please try again.";

export async function signUpAction(input: unknown): Promise<SignUpResult> {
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
    const { event } = await signUpEventOwner(parsed.data);
    slug = event.slug;
    eventName = event.name;
  } catch (error) {
    if (error instanceof CantSignUpError) return { ok: false, message: CANT_SIGN_UP };
    if (error instanceof NameTakenError) return { ok: false, message: NAME_TAKEN, fieldErrors: { eventName: NAME_TAKEN } };
    if (error instanceof TooManySignUpsError) {
      return { ok: false, message: "You've created several events in the last hour. Please wait a while and try again." };
    }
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
  return { ok: true, slug, eventName, signedIn };
}
