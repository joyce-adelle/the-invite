import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { SupportList } from "@/components/app/admin/support-list";
import { SupportTabs } from "@/components/app/admin/support-tabs";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireEventRole } from "@/lib/admin-session";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { getSupportCounts, getSupportRequests } from "@/lib/data/support";
import { parseSupportView, viewToSupportStatus } from "@/lib/support-filters";
import { cn } from "@/lib/utils";

export async function SupportRequests({
  params,
  searchParams,
}: {
  params: PageProps<"/admin/[slug]/support">["params"];
  searchParams: PageProps<"/admin/[slug]/support">["searchParams"];
}) {
  const { slug } = await params;
  const { event } = await requireEventRole(slug, EVENT_ROLE.ADMIN);

  const view = parseSupportView(await searchParams);
  const status = viewToSupportStatus(view);
  const eventId = event.id;
  const [counts, requests] = await Promise.all([
    getSupportCounts(eventId),
    getSupportRequests(eventId, { status }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Help requests"
        description="Messages guests have sent from the invitation pages."
        actions={
          <Link href={routes.admin(slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            <ArrowLeft aria-hidden /> Dashboard
          </Link>
        }
      />
      <SupportTabs
        slug={slug}
        view={view}
        counts={{ open: counts.OPEN, resolved: counts.RESOLVED, all: counts.all }}
      />
      <SupportList
        requests={requests}
        view={view}
        total={status ? counts[status] : counts.all}
      />
    </div>
  );
}
