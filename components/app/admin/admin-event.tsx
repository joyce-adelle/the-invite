import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileDown } from "lucide-react";
import { z } from "zod";

import { AdminShell } from "@/components/app/admin/admin-shell";
import { EventAdminActions } from "@/components/app/admin/event-admin-actions";
import { EventStatusBadge } from "@/components/app/admin/event-status-badge";
import { OwnerActions } from "@/components/app/admin/owner-actions";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getDesign } from "@/config/designs";
import { getEventForAdmin } from "@/lib/data/platform";
import { formatDateTime } from "@/lib/format-date";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** One event in the console: its facts, what the Admin can do to it, and its owners. */
export function AdminEvent({ params }: { params: PageProps<"/admin/events/[id]">["params"] }) {
  return (
    <AdminShell current="events">
      <EventDetail params={params} />
    </AdminShell>
  );
}

async function EventDetail({ params }: { params: PageProps<"/admin/events/[id]">["params"] }) {
  const { id } = await params;
  const event = z.uuid().safeParse(id).success ? await getEventForAdmin(id) : null;
  if (!event) notFound();

  return (
    <div className="space-y-8">
      <Link href={routes.adminEvents()} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2")}>
        <ArrowLeft aria-hidden /> Events
      </Link>
      <PageHeader
        title={event.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{event.slug}</span>
            <EventStatusBadge status={event.status} waiting={event.publishRequestedAt !== null} />
            <span>· {getDesign(event.designKey).name}</span>
            <span>· {event.approvedGuests} approved guests</span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={routes.manage(event.slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              <ExternalLink aria-hidden /> Open the event
            </Link>
            <a href={routes.manageSampleCard(event.slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              <FileDown aria-hidden /> Sample card
            </a>
          </div>
        }
      />

      <section aria-labelledby="actions" className="space-y-3">
        <h2 id="actions" className="text-lg font-semibold">
          Status and email
        </h2>
        <p className="text-sm text-muted-foreground">
          Created {formatDateTime(event.createdAt, event.timeZone)} · last changed {formatDateTime(event.updatedAt, event.timeZone)}
        </p>
        <EventAdminActions
          eventId={event.id}
          eventName={event.name}
          status={event.status}
          emailEnabled={event.emailEnabled}
          seen={event.updatedAt.toISOString()}
        />
      </section>

      <section aria-labelledby="owners" className="space-y-3">
        <h2 id="owners" className="text-lg font-semibold">
          Owners
        </h2>
        {event.owners.length === 0 ? (
          <p className="text-sm text-muted-foreground">This event has no owner account.</p>
        ) : (
          <ul className="space-y-3">
            {event.owners.map((owner) => (
              <li key={owner.id}>
                <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm">
                    <span className="font-medium">{owner.username}</span>
                    {owner.contactEmail && <span className="text-muted-foreground"> · {owner.contactEmail}</span>}{" "}
                    {owner.disabled && <Badge variant="destructive">Disabled</Badge>}
                  </div>
                  <OwnerActions eventId={event.id} owner={{ id: owner.id, username: owner.username, disabled: owner.disabled }} />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
