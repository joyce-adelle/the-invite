import Link from "next/link";
import { Search } from "lucide-react";

import { AdminShell } from "@/components/app/admin/admin-shell";
import { EventStatusBadge } from "@/components/app/admin/event-status-badge";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EVENT_LIST_LIMIT, listEventsForAdmin } from "@/lib/data/platform";
import { formatDateTime } from "@/lib/format-date";
import { routes } from "@/lib/routes";

/** Every event, with a search by name or address. */
export function AdminEvents({ searchParams }: { searchParams: PageProps<"/admin/events">["searchParams"] }) {
  return (
    <AdminShell current="events">
      <EventList searchParams={searchParams} />
    </AdminShell>
  );
}

async function EventList({ searchParams }: { searchParams: PageProps<"/admin/events">["searchParams"] }) {
  const q = (await searchParams).q;
  const search = typeof q === "string" ? q : "";
  const { events, more } = await listEventsForAdmin(search);

  return (
    <div className="space-y-6">
      <PageHeader title="Events" description="Every event on TheInvite, newest first. Open one to publish or end it, switch email, or help its owner." />
      <form action={routes.adminEvents()} className="flex max-w-md gap-2" role="search">
        <label htmlFor="event-search" className="sr-only">
          Search by name or address
        </label>
        <Input id="event-search" name="q" defaultValue={search} placeholder="Search by name or address" />
        <Button type="submit" variant="outline">
          <Search aria-hidden /> Search
        </Button>
      </form>
      {more && (
        <p className="text-sm text-muted-foreground" role="status">
          Showing the newest {EVENT_LIST_LIMIT}. Search to find older ones.
        </p>
      )}
      {events.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">{search ? "No event matches that." : "No events yet."}</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-right">Approved guests</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Last changed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <Link href={routes.adminEvent(e.id)} className="font-medium text-primary underline-offset-2 hover:underline">
                      {e.name}
                    </Link>
                    <div className="font-mono text-xs text-muted-foreground">{e.slug}</div>
                  </TableCell>
                  <TableCell>
                    <EventStatusBadge status={e.status} waiting={e.publishRequestedAt !== null} />
                  </TableCell>
                  <TableCell className="text-sm">
                    {e.owners.length === 0
                      ? "—"
                      : e.owners.map((o) => (
                          <div key={o.id}>
                            {o.username}
                            {o.contactEmail && <span className="text-muted-foreground"> · {o.contactEmail}</span>}
                          </div>
                        ))}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{e.approvedGuests}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(e.createdAt, e.timeZone)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(e.updatedAt, e.timeZone)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
