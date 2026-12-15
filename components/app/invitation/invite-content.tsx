import { HostUnavailable } from "./host-unavailable";
import { PageHeader } from "@/components/common/page-header";
import { RequestForm } from "./request-form";
import { getRequestableHost } from "@/lib/data/hosts";
import { hostHasCapacity } from "@/lib/data/guests";
import { getCurrentEvent } from "@/lib/data/events";
import { notFound } from "next/navigation";

export default async function InviteContent({
  params,
}: {
  params: PageProps<"/invite/[hostId]">["params"];
}) {
  // The address segment is the host's slug (the folder is still called [hostId] until PR 3 moves it).
  const { hostId: hostSlug } = await params;
  const { id: eventId } = await getCurrentEvent();
  // The id stays on the server: the form only gets the slug.
  const host = await getRequestableHost(eventId, hostSlug);
  if (!host) notFound();

  const open = await hostHasCapacity(eventId, host.id);

  return (
    <>
      <PageHeader
        variant="public"
        eyebrow="Your invitation"
        title={host.name}
        description={
          open
            ? "We would be honoured to have you with us. Share a few details below and we will send your access card."
            : undefined
        }
      />
      <div className="mt-10 rounded-2xl border border-gold/30 border-t-gold bg-card/90 p-6 shadow-md backdrop-blur-sm sm:p-8">
        {open ? <RequestForm hostSlug={host.slug} /> : <HostUnavailable />}
      </div>
    </>
  );
}
