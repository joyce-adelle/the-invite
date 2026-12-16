import Link from "next/link";

import { AdminShell } from "@/components/app/admin/admin-shell";
import { DeleteDraftButton } from "@/components/app/admin/delete-draft-button";
import { PageHeader } from "@/components/common/page-header";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listOldDrafts, OLD_DRAFT_DAYS } from "@/lib/data/platform";
import { formatDateTime } from "@/lib/format-date";
import { routes } from "@/lib/routes";

/** Drafts nobody has touched for a month, with no guests: delete them to free their addresses. */
export function AdminDrafts() {
  return (
    <AdminShell current="drafts">
      <DraftList />
    </AdminShell>
  );
}

async function DraftList() {
  const drafts = await listOldDrafts();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Old drafts"
        description={`Drafts nobody has changed for ${OLD_DRAFT_DAYS} days, with no guests and no request to publish. Deleting one removes it and its staff accounts, and frees its address.`}
      />
      {drafts.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">No old drafts.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Last changed</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drafts.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <Link href={routes.adminEvent(d.id)} className="font-medium text-primary underline-offset-2 hover:underline">
                      {d.name}
                    </Link>
                    <div className="font-mono text-xs text-muted-foreground">{d.slug}</div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {d.owners.map((o) => (
                      <div key={o.id}>
                        {o.username}
                        {o.contactEmail && <span className="text-muted-foreground"> · {o.contactEmail}</span>}
                      </div>
                    ))}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(d.createdAt, d.timeZone)}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(d.updatedAt, d.timeZone)}</TableCell>
                  <TableCell className="text-right">
                    <DeleteDraftButton eventId={d.id} name={d.name} seen={d.updatedAt.toISOString()} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
