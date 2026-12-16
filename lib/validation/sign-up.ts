import { z } from "zod";

import { passwordSchema, usernameSchema } from "@/lib/validation/account";
import { EVENT_NAME_MAX, oneLine } from "@/lib/validation/event";

// Signing up: a new event and its owner's account, in one go, from an invite
// (docs/plans/stage-5-organisers.md, stage-7-admin-console.md). The email comes
// from the invite, not from the form. Shared by the form (instant feedback) and
// the server action (the check that counts). Safe to import from client components.

/** The one answer for an invite link that can't be used (used, cancelled, expired, or never one). */
export const INVITE_GONE = "This invite link can't be used any more. Ask us for a new one.";


/** Shown when every address the name could give is taken. */
export const NAME_TAKEN = "Too many events already have this name. Please add something to make it your own, like a date or a place.";

export const signUpSchema = z.object({
  eventName: z
    .string()
    .transform(oneLine)
    .pipe(
      z
        .string()
        .min(1, "Please enter your event's name.")
        .max(EVENT_NAME_MAX, `That's too long: at most ${EVENT_NAME_MAX} characters.`)
        .refine((name) => /[\p{L}\p{N}]/u.test(name), "The name needs at least one letter or number."),
    ),
  username: usernameSchema,
  password: passwordSchema,
});

export type SignUp = z.infer<typeof signUpSchema>;
export type SignUpField = keyof SignUp;
