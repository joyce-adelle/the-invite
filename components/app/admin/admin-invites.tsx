import Link from "next/link";

import { AdminShell } from "@/components/app/admin/admin-shell";
import { InviteActions, SendInviteForm } from "@/components/app/admin/invite-forms";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format-date";
import { INVITE_DAYS, INVITE_LIST_LIMIT, listInvites, type InviteState } from "@/lib/invites";
import { routes } from "@/lib/routes";

const STATE: Record<InviteState, { label: string; variant: "success" | "secondary" | "outline" | "destructive" }> = {
  pending: { label: "Waiting", variant: "secondary" },
  used: { label: "Used", variant: "success" },
  expired: { label: "Expired", variant: "outline" },
  cancelled: { label: "Cancelled", variant: "outline" },
};

/** Invite people to sign up; see, resend or cancel invites. */
export function AdminInvites() {
  return (
    <AdminShell current="invites">
      <InviteList />
    </AdminShell>
  );
}

async function InviteList() {
  const invites = await listInvites();
  const tz = "Africa/Lagos";
  return (
    <div className="space-y-8">
      <PageHeader
        title="Invites"
        description={`Invite someone to create an event: they get an email with a link that works once, for ${INVITE_DAYS} days. Using it proves the email is theirs.`}
      />
      <SendInviteForm />
      {invites.length >= INVITE_LIST_LIMIT && (
        <p className="text-sm text-muted-foreground" role="status">
          Showing the newest {INVITE_LIST_LIMIT} invites.
        </p>
      )}
      {invites.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">No invites yet.</Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Event</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((invite) => (
                <TableRow key={invite.id}>
                  <TableCell className="font-medium">{invite.email}</TableCell>
                  <TableCell>
                    <Badge variant={STATE[invite.state].variant}>{STATE[invite.state].label}</Badge>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {formatDateTime(invite.sentAt, tz)}
                    {invite.state === "pending" && <div className="text-xs text-muted-foreground">until {formatDateTime(invite.expiresAt, tz)}</div>}
                  </TableCell>
                  <TableCell className="text-sm">
                    {invite.event ? (
                      <Link href={routes.adminEvent(invite.event.id)} className="text-primary underline-offset-2 hover:underline">
                        {invite.event.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {invite.state !== "used" && (
                      <InviteActions
                        id={invite.id}
                        email={invite.email}
                        canResend={invite.state === "pending" || invite.state === "expired"}
                        canCancel={invite.state === "pending"}
                        canDelete={invite.state === "expired" || invite.state === "cancelled"}
                      />
                    )}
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
