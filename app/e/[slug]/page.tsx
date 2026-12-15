import { Suspense } from "react";

import HostGrid from "@/components/app/home/host-grid";
import HostGridSkeleton from "@/components/app/home/host-grid-skeleton";
import { EventEnded } from "@/components/app/invitation/event-ended";
import { SupportForm } from "@/components/app/invitation/support-form";
import { PageHeader } from "@/components/common/page-header";
import { PublicShell } from "@/components/layout/public-shell";
import { notFound } from "next/navigation";
import { findPublicEvent } from "@/lib/public-event";

export async function generateMetadata({ params }: PageProps<"/e/[slug]">) {
  const event = await findPublicEvent((await params).slug);
  return { title: event ? event.name : "Not found" };
}

async function EventHome({ params }: { params: PageProps<"/e/[slug]">["params"] }) {
  const event = await findPublicEvent((await params).slug);
  if (!event) notFound();

  if (event.status !== "PUBLISHED") {
    return <EventEnded name={event.name} />;
  }

  return (
    <>
      <PageHeader
        variant="public"
        eyebrow="You are invited"
        title={event.name}
        description="We would be delighted to welcome you. Please begin by choosing who you are celebrating with."
      />

      <section aria-labelledby="hosts-heading" className="mt-14">
        <h2
          id="hosts-heading"
          className="text-center text-xs font-medium tracking-[0.25em] text-muted-foreground uppercase"
        >
          Who are you celebrating with?
        </h2>
        <Suspense fallback={<HostGridSkeleton />}>
          <HostGrid eventId={event.id} slug={event.slug} />
        </Suspense>
      </section>

      <SupportForm className="mt-14 border-t pt-8" />
    </>
  );
}

export default function PublicEventPage({ params }: PageProps<"/e/[slug]">) {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <Suspense fallback={<HostGridSkeleton />}>
        <EventHome params={params} />
      </Suspense>
    </PublicShell>
  );
}
