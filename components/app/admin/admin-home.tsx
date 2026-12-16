import Link from "next/link";
import { ExternalLink, FileDown } from "lucide-react";

import { AdminShell } from "@/components/app/admin/admin-shell";
import { EventStatusBadge } from "@/components/app/admin/event-status-badge";
import { PublishDecision } from "@/components/app/admin/publish-decision";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getDesign } from "@/config/designs";
import { listPublishRequests } from "@/lib/data/events";
import { formatDateTime } from "@/lib/format-date";
import { routes } from "@/lib/routes";
import { recentlyChangedLiveEvents } from "@/lib/data/platform";
import { cn } from "@/lib/utils";

/** The console's overview: events waiting to be published, and live events changed lately. */
export function AdminHome() {
  return (
    <AdminShell current="overview">
      <Overview />
    </AdminShell>
  );
}

/** Read only once AdminShell has checked for the Admin (it renders its children after). */
async function Overview() {
  const [requests, changed] = await Promise.all([listPublishRequests(), recentlyChangedLiveEvents(7)]);
  return (
      <div className="space-y-12">
        <div className="space-y-8">
        <PageHeader
          title="Waiting to be published"
          description="Owners ask before their event opens to guests. Look at it, then publish it or say what to change."
        />
        {requests.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">Nothing is waiting.</Card>
        ) : (
          <ul className="space-y-4">
            {requests.map((r) => (
              <li key={r.id}>
                <Card className="space-y-4 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl text-primary">{r.name}</h2>
                      <p className="text-sm text-muted-foreground">
                        <span className="font-mono">{r.slug}</span> · asked {formatDateTime(r.publishRequestedAt!, r.timeZone)} ·{" "}
                        {getDesign(r.designKey).name} · {r.maxTables} tables × {r.seatsPerTable} · {r.venue ?? "no venue yet"}
                      </p>
                      <p className="text-sm">
                        Owner:{" "}
                        {r.owners.map((o) => (
                          <span key={o.username} className="font-medium">
                            {o.username}
                            {o.contactEmail && <span className="font-normal text-muted-foreground"> ({o.contactEmail})</span>}
                          </span>
                        ))}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link href={routes.manage(r.slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                        <ExternalLink aria-hidden /> Open the event
                      </Link>
                      <a href={routes.manageSampleCard(r.slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                        <FileDown aria-hidden /> Sample card
                      </a>
                    </div>
                  </div>
                  <PublishDecision eventId={r.id} eventName={r.name} seen={r.updatedAt.toISOString()} />
                </Card>
              </li>
            ))}
          </ul>
        )}
        </div>

        <section aria-labelledby="changed" className="space-y-4">
          <h2 id="changed" className="text-lg font-semibold">
            Live events changed in the last 7 days (by anyone, you included)
          </h2>
          {changed.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {changed.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={routes.adminEvent(e.id)} className="font-medium text-primary underline-offset-2 hover:underline">
                      {e.name}
                    </Link>
                    <EventStatusBadge status={e.status} />
                  </span>
                  <span className="text-muted-foreground">changed {formatDateTime(e.updatedAt, e.timeZone)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
  );
}
