import Link from "next/link";
import { Download } from "lucide-react";
import { Suspense } from "react";

import { AddGuestButton } from "@/components/app/manage/add-guest-button";
import { AttendanceCards } from "@/components/app/manage/attendance-cards";
import { CheckInFilter } from "@/components/app/manage/check-in-filter";
import { GuestsList } from "@/components/app/manage/guests-list";
import { HostCapacity } from "@/components/app/manage/host-capacity";
import { HostFilter } from "@/components/app/manage/host-filter";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";
import { StatsCards } from "@/components/app/manage/stats-cards";
import { StatusTabs } from "@/components/app/manage/status-tabs";
import { PageHeader } from "@/components/common/page-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requireEventRole } from "@/lib/session";
import { EVENT_ROLE } from "@/lib/roles";
import { routes } from "@/lib/routes";
import { parseFilters } from "@/lib/dashboard-filters";
import { getDashboardCounts } from "@/lib/data/guests";

export async function Dashboard({
  params,
  searchParams,
}: {
  params: PageProps<"/manage/[slug]">["params"];
  searchParams: PageProps<"/manage/[slug]">["searchParams"];
}) {
  const { slug } = await params;
  const { role, event } = await requireEventRole(slug, EVENT_ROLE.MANAGER);

  const counts = await getDashboardCounts(event.id);
  const filters = parseFilters(
    slug,
    await searchParams,
    counts.hosts.map((host) => host.hostId),
  );
  const host = counts.hosts.find(
    (candidate) => candidate.hostId === filters.host,
  );

  // Tab counts follow the host filter; the cards and capacity above stay event-wide.
  const tabCounts = host ? host.byStatus : counts.byStatus;
  const tabTotal = host
    ? Object.values(host.byStatus).reduce((a, b) => a + b, 0)
    : counts.total;

  // One ZIP of every approved guest's card (or the filtered host's).
  const cardCount = (host ? host.byStatus : counts.byStatus).APPROVED;

  const hostOptions = counts.hosts.map((h) => ({ id: h.hostId, name: h.name }));
  const tablesByHost = Object.fromEntries(
    counts.hosts.map((h) => [h.hostId, h.tables]),
  );

  return (
    <div className="space-y-10">
      <PageHeader
        title="Dashboard"
        description="Review invitation requests and manage approved guests."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {cardCount > 0 && (
              <a
                href={routes.manageAllCards(slug, host?.hostId)}
                className={cn(buttonVariants({ variant: "outline" }))}
              >
                <Download aria-hidden />
                {host ? `Download ${host.name}'s cards` : "Download all cards"} ({cardCount})
              </a>
            )}
            <AddGuestButton hosts={hostOptions} defaultHostId={host?.hostId} />
          </div>
        }
      />

      <section aria-labelledby="overview-heading" className="space-y-3">
        <h2 id="overview-heading" className="sr-only">
          Overview
        </h2>
        <StatsCards counts={counts} />
      </section>

      <section aria-labelledby="attendance-heading" className="space-y-3">
        <div>
          <h2 id="attendance-heading" className="text-lg font-semibold">
            Attendance
          </h2>
          <p className="text-sm text-muted-foreground">
            Approved guests who have checked in at the door.
          </p>
        </div>
        <AttendanceCards attendance={counts.attendance} />
        <Link
          href={routes.checkInProgress(slug)}
          className="inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Check-in progress at the door, printed cards included →
        </Link>
      </section>

      <section aria-labelledby="capacity-heading" className="space-y-3">
        <div>
          <h2 id="capacity-heading" className="text-lg font-semibold">
            Host capacity
          </h2>
          <p className="text-sm text-muted-foreground">
            Approved guests against each host&apos;s digital places. Seats at
            physical tables are taken by printed cards. Pending requests
            don&apos;t use capacity.
          </p>
        </div>
        <HostCapacity slug={slug} hosts={counts.hosts} canManage={role === EVENT_ROLE.OWNER} />
      </section>

      <section aria-labelledby="guests-heading" className="space-y-4">
        <h2 id="guests-heading" className="text-lg font-semibold">
          Guests
        </h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <StatusTabs
            filters={filters}
            counts={{ ...tabCounts, all: tabTotal }}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {filters.status === "approved" && (
              <CheckInFilter filters={filters} />
            )}
            <HostFilter hosts={hostOptions} filters={filters} />
          </div>
        </div>
        <Suspense
          key={`${filters.status}:${filters.host}:${filters.checkIn}:${filters.page}`}
          fallback={<ListSkeleton />}
        >
          <GuestsList
            filters={filters}
            hostName={host?.name}
            tablesByHost={tablesByHost}
            hosts={hostOptions}
          />
        </Suspense>
      </section>
    </div>
  );
}
