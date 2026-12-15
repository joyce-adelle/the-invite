import { LoginForm } from "@/components/app/admin/login-form";
import { PageHeader } from "@/components/common/page-header";
import { getCheckInSession } from "@/lib/admin-session";
import { redirect } from "next/navigation";
import { safeReturnPath } from "@/lib/check-in/check-in-path";
import { getEventBySlug } from "@/lib/data/events";
import { homeFor } from "@/lib/roles";
import { isEventSlug } from "@/lib/validation/event";

/**
 * Shows the sign-in page, or sends someone already signed in on: back to the
 * check-in page they came from (?next=), or to their own home, the dashboard
 * for an admin and the check-in page for a check-in account. A link with
 * ?event=<address> fills in the event, and names it when it is a public one (a
 * draft's name isn't given away).
 */
export async function LoginGate({
  searchParams,
}: {
  searchParams: PageProps<"/admin/login">["searchParams"];
}) {
  const params = await searchParams;
  const next = safeReturnPath(params.next);
  const access = await getCheckInSession();
  if (access) redirect(next ?? homeFor(access.role));

  const slug = isEventSlug(params.event) ? params.event : undefined;
  const event = slug ? await getEventBySlug(slug) : null;
  const name = event && event.status !== "DRAFT" ? event.name : "TheInvite";

  return (
    <>
      <PageHeader variant="public" eyebrow="Staff sign in" title={name} />
      <div className="mt-10 rounded-2xl border border-border bg-card/60 p-6 shadow-sm sm:p-8">
        <LoginForm next={next ?? undefined} event={slug} />
      </div>
    </>
  );
}
