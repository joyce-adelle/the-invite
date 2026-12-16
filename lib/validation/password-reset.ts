// Messages and checks for resetting an owner's password with an emailed code
// (lib/password-reset.ts). Safe to import from client components.

/** What anyone who asks for a code is told, whether or not one was sent. */
export const CODE_SENT =
  "If that's the owner of this event, we've emailed a code to the address they signed up with (unless a few were asked for in the last hour, or too many wrong codes were tried today: then try again tomorrow, or ask us to reset it). It works for 10 minutes. Managers and door staff: ask your event's owner to reset your password.";

/** What any code that can't be used gets, whatever the reason. */
export const CODE_REFUSED = "That code didn't work. Check it, or ask for a new one.";

export const isResetCode = (value: unknown): value is string => typeof value === "string" && /^\d{6}$/.test(value.trim());
