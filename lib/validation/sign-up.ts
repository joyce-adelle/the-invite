import { z } from "zod";

import { passwordSchema, usernameSchema } from "@/lib/validation/account";
import { EVENT_NAME_MAX, oneLine } from "@/lib/validation/event";

// Signing up: a new event and its owner's account, in one go
// (docs/plans/stage-5-organisers.md). Shared by the form (instant feedback) and
// the server action (the check that counts). Safe to import from client components.

/** The one answer for an address that may not sign up, whatever the reason. */
export const CANT_SIGN_UP = "That email can't sign up yet. TheInvite is open to invited organisers only for now.";

export const EMAIL_MAX = 254;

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
  email: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .pipe(z.email("Please enter a valid email address.").max(EMAIL_MAX, "That email address is too long.")),
  password: passwordSchema,
});

export type SignUp = z.infer<typeof signUpSchema>;
export type SignUpField = keyof SignUp;
