// Who may sign up (and so create an event) during the beta
// (docs/plans/stage-5-organisers.md). A hard-coded list of made-up TEST
// addresses, plus any in ORGANISER_SIGNUP_EMAILS (comma-separated, set on the
// server, never committed), with no email verification: stage 7's invitations
// replace both. THIS REPOSITORY IS PUBLIC: never put a real person's address in
// the list below; give real testers' addresses through the environment instead.
//
// Because nothing proves the person owns the address, sign-up is open only when
// running locally (NODE_ENV "development" or "test") or when
// ALLOW_TEST_ORGANISER_SIGNUP=true is set. Anything else, an unset NODE_ENV
// included, keeps it closed.

type Env = Record<string, string | undefined>;

/** Made-up addresses that may sign up, compared without case. */
export const ORGANISER_TEST_EMAILS: readonly string[] = [
  "organiser1@example.test",
  "organiser2@example.test",
  "organiser3@example.test",
];

/** Whether sign-up is open at all here. */
export function organiserSignUpOpen(env: Env = process.env): boolean {
  return env.NODE_ENV === "development" || env.NODE_ENV === "test" || env.ALLOW_TEST_ORGANISER_SIGNUP === "true";
}

/** The addresses that may sign up: the made-up ones, and the server's own list. */
function allowedEmails(env: Env): string[] {
  const extra = (env.ORGANISER_SIGNUP_EMAILS ?? "").split(",");
  return [...ORGANISER_TEST_EMAILS, ...extra].map((email) => email.trim().toLowerCase()).filter(Boolean);
}

/** Whether this address may sign up: sign-up is open and the address is on a list. */
export function mayOrganiserSignUp(email: string, env: Env = process.env): boolean {
  if (!organiserSignUpOpen(env)) return false;
  const wanted = email.trim().toLowerCase();
  return wanted !== "" && allowedEmails(env).includes(wanted);
}
