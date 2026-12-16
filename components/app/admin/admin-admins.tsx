import { AdminShell } from "@/components/app/admin/admin-shell";
import { AddAdminForm, AdminAccountActions } from "@/components/app/admin/admin-account-forms";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAdmins } from "@/lib/data/platform-admins";
import { formatDateTime } from "@/lib/format-date";
import { getPlatformAdmin } from "@/lib/session";

/** The platform's own Admins: add one, reset their password, disable or enable them. */
export function AdminAdmins() {
  return (
    <AdminShell current="admins">
      <AdminList />
    </AdminShell>
  );
}

async function AdminList() {
  const me = (await getPlatformAdmin())!;
  const admins = await listAdmins(me.user.id);
  return (
    <div className="space-y-8">
      <PageHeader
        title="Admins"
        description="People who run TheInvite: they see every event and can do anything in it. They sign in at /login with no event."
      />
      <AddAdminForm />
      <Card className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Username</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {admins.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">
                  {a.username} {a.isYou && <Badge variant="secondary">You</Badge>}
                </TableCell>
                <TableCell>{a.disabled ? <Badge variant="destructive">Disabled</Badge> : <Badge variant="success">Active</Badge>}</TableCell>
                <TableCell className="text-sm whitespace-nowrap">{formatDateTime(a.createdAt, "Africa/Lagos")}</TableCell>
                <TableCell className="text-right">
                  <AdminAccountActions admin={{ id: a.id, username: a.username, disabled: a.disabled }} isYou={a.isYou} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
