import { LoginForm } from "@/components/app/manage/login-form";
import { PageHeader } from "@/components/common/page-header";
import { getCurrentSession, getEventAccess } from "@/lib/session";
import { redirect } from "next/navigation";
import { safeReturnPath } from "@/lib/check-in/check-in-path";
import { getEventBySlug } from "@/lib/data/events";
import { afterVisitingLogin } from "@/lib/login-redirect";
import { EVENT_ROLE } from "@/lib/roles";
import { isEventSlug } from "@/lib/validation/event";

/**
 * Shows the sign-in page, or sends someone already signed in on (see
 * lib/login-redirect.ts): back to the check-in page they came from (?next=), or
 * to their own home in the event. A link with
 * ?event=<address> fills in the event, and names it when it is a public one (a
 * draft's name isn't given away).
 */
export async function LoginGate({
  searchParams,
  eventParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
  /** On an event's own sign-in page (/e/<address>/login): the event is fixed, and its field hidden. */
  eventParams?: Promise<{ slug: string }>;
}) {
  const params = await searchParams;
  const next = safeReturnPath(params.next);
  const fixed = eventParams ? (await eventParams).slug : undefined;
  const wanted = fixed ?? params.event;
  const slug = isEventSlug(wanted) ? wanted : undefined;

  // Already signed in: on to where they were going, unless the form is what they need (lib/login-redirect.ts).
  const signedIn = (await getCurrentSession()) !== null;
  const access = signedIn && slug ? await getEventAccess(slug, EVENT_ROLE.CHECK_IN) : null;
  const destination = afterVisitingLogin({ signedIn, slug, next, role: access?.role });
  if (destination) redirect(destination);

  const event = slug ? await getEventBySlug(slug) : null;
  const name = event && event.status !== "DRAFT" ? event.name : "TheInvite";

  return (
    <>
      <PageHeader variant="public" eyebrow="Staff sign in" title={name} />
      <div className="mt-10 rounded-2xl border border-border bg-card/60 p-6 shadow-sm sm:p-8">
        <LoginForm next={next ?? undefined} event={slug} fixedEvent={Boolean(fixed && slug)} />
      </div>
    </>
  );
}
