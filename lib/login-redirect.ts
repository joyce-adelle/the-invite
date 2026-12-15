import { homeFor, type EventRole } from "@/lib/roles";
import { routes } from "@/lib/routes";

// What the sign-in page does when it is opened by someone who is already signed
// in: send them on, or show the form. No server imports, so it can be tested.

/**
 * Where to send a person who opened the sign-in page, or null to show the form.
 *
 *  - Signed out: the form.
 *  - Signed in, with no event in the link and nowhere to go: their events.
 *  - Signed in, with no event but a guest's code to go back to (`next`): the form.
 *    The restricted QR page links here without the event, because naming it would
 *    reveal whose code it is, and someone signed in to a different event must be
 *    able to reach the form to sign in as someone else (sending them back to the
 *    same page leaves them stuck).
 *  - Signed in, with an event in the link: on to the code or their home there if
 *    they work at it, otherwise the form (they may want another account).
 */
export function afterVisitingLogin({
  signedIn,
  slug,
  next,
  role,
}: {
  signedIn: boolean;
  slug?: string;
  next?: string | null;
  /** Their role in the event in the link, if there is one. */
  role?: EventRole | null;
}): string | null {
  if (!signedIn) return null;
  if (!slug) return next ? null : routes.manageHome;
  return role ? (next ?? homeFor(role, slug)) : null;
}
