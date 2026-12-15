import { Suspense } from "react";
import { notFound } from "next/navigation";

import { EventProvider } from "@/components/app/event-context";
import { toClientEvent } from "@/lib/client-event";
import { findPublicEvent } from "@/lib/public-event";

async function Frame({ params, children }: { params: LayoutProps<"/e/[slug]">["params"]; children: React.ReactNode }) {
  const { slug } = await params;
  const event = await findPublicEvent(slug);
  // A draft, and an address with no event, are the same to the public.
  if (!event) notFound();
  return <EventProvider event={toClientEvent(event)}>{children}</EventProvider>;
}

// What a guest sees of an event. Each page still looks the event up itself.
export default function PublicEventLayout({ params, children }: LayoutProps<"/e/[slug]">) {
  return (
    <Suspense fallback={null}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}
