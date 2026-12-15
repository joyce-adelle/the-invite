import { HostUnavailable } from "./host-unavailable";
import { PageHeader } from "@/components/common/page-header";
import { RequestForm } from "./request-form";
import { BackLink } from "@/components/common/back-link";
import { EventEnded } from "@/components/app/invitation/event-ended";
import { getRequestableHost } from "@/lib/data/hosts";
import { hostHasCapacity } from "@/lib/data/guests";
import { findPublicEvent } from "@/lib/public-event";
import { routes } from "@/lib/routes";
import { notFound } from "next/navigation";

export default async function InviteContent({
  params,
}: {
  params: PageProps<"/e/[slug]/invite/[hostSlug]">["params"];
}) {
  const { slug, hostSlug } = await params;
  const event = await findPublicEvent(slug);
  if (!event) notFound();
  // An ended event takes no requests, whoever has the link.
  if (event.status !== "PUBLISHED") return <EventEnded name={event.name} />;

  // The id stays on the server: the form only gets the slug.
  const host = await getRequestableHost(event.id, hostSlug);
  if (!host) notFound();

  const open = await hostHasCapacity(event.id, host.id);

  return (
    <>
      <BackLink href={routes.event(slug)}>Choose a different host</BackLink>
      <PageHeader
        variant="public"
        eyebrow="Your invitation"
        title={host.name}
        description={
          open
            ? event.emailEnabled
              ? "We would be honoured to have you with us. Share a few details below and we will send your access card."
              : "We would be honoured to have you with us. Share a few details below and your host will share your access card with you."
            : undefined
        }
      />
      <div className="mt-10 rounded-2xl border border-gold/30 border-t-gold bg-card/90 p-6 shadow-md backdrop-blur-sm sm:p-8">
        {open ? <RequestForm hostSlug={host.slug} /> : <HostUnavailable />}
      </div>
    </>
  );
}
