import Link from "next/link";
import { ExternalLink, FileDown } from "lucide-react";

import { PublishDecision } from "@/components/app/admin/publish-decision";
import { SignOutButton } from "@/components/app/manage/sign-out-button";
import { PageHeader } from "@/components/common/page-header";
import { ManageShell } from "@/components/layout/manage-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getDesign } from "@/config/designs";
import { listPublishRequests } from "@/lib/data/events";
import { formatDateTime } from "@/lib/format-date";
import { routes } from "@/lib/routes";
import { requirePlatformAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";

/** The platform Admin's page: for now, the events waiting to be published. */
export async function AdminHome() {
  const session = await requirePlatformAdmin();
  const requests = await listPublishRequests();

  return (
    <ManageShell
      eventName="TheInvite"
      label="Admin"
      actions={
        <div className="flex items-center gap-3">
          <Link href={routes.manageHome} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "text-muted-foreground")}>
            All events
          </Link>
          <SignOutButton name={session.user.displayUsername ?? session.user.username ?? session.user.name} />
        </div>
      }
    >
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
                        <span className="font-mono">{r.slug}</span> · asked {formatDateTime(r.publishRequestedAt!, "Africa/Lagos")} ·{" "}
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
                  <PublishDecision eventId={r.id} eventName={r.name} />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ManageShell>
  );
}
