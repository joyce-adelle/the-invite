import Link from "next/link";
import { ArrowLeft, Crown, ShieldCheck, Users } from "lucide-react";

import { CopyField } from "@/components/common/copy-field";
import { AccountActions } from "@/components/app/manage/account-actions";
import { AddAccountButton } from "@/components/app/manage/add-account-button";
import { DateCell } from "@/components/app/manage/date-cell";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireEventRole } from "@/lib/session";
import { routes } from "@/lib/routes";
import { EVENT_ROLE } from "@/lib/roles";
import { listStaffAccounts, type StaffAccount } from "@/lib/staff-accounts";
import { cn } from "@/lib/utils";

/**
 * Managers only: every staff account of the event. Any manager manages check-in
 * users; only an owner adds or changes managers; nobody changes an owner or their
 * own account here. The server enforces all of it (lib/staff-accounts.ts); this
 * only hides what it would refuse.
 */
export async function StaffAccounts({ params }: { params: PageProps<"/manage/[slug]/accounts">["params"] }) {
  const { slug } = await params;
  const { user: me, event, role } = await requireEventRole(slug, EVENT_ROLE.MANAGER);
  const owner = role === EVENT_ROLE.OWNER;
  const [managers, checkIns] = await Promise.all([
    listStaffAccounts(event.id, "managers"),
    listStaffAccounts(event.id, EVENT_ROLE.CHECK_IN),
  ]);

  return (
    <div className="space-y-10">
      <PageHeader
        title="Staff accounts"
        description="Who can sign in to this event: owners and managers who run it, and check-in users for the door."
        actions={
          <Link href={routes.manage(slug)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            <ArrowLeft aria-hidden /> Dashboard
          </Link>
        }
      />

      <div className="-mt-4 max-w-2xl">
        <CopyField
          id="staff-signin-link"
          label="Sign-in link"
          path={routes.login({ event: event.slug })}
          hint="Everyone here signs in at this link with their username and password. Send it to each new account."
        />
      </div>

      <AccountsSection
        title="Managers"
        description={
          owner
            ? "Owners can do everything and can't be changed here. You can add, disable or reset managers."
            : "Only an owner can add or change managers."
        }
        accounts={managers}
        meId={me.id}
        add={owner ? EVENT_ROLE.MANAGER : null}
        canManage={(account) => owner && account.role === EVENT_ROLE.MANAGER}
      />

      <AccountsSection
        title="Check-in users"
        description="For door staff. They can only open a guest's QR code and confirm their check-in: no dashboard, guest list, emails or settings."
        accounts={checkIns}
        meId={me.id}
        add={EVENT_ROLE.CHECK_IN}
        canManage={() => true}
        empty={{ title: "No check-in users yet", hint: "Add one for each person checking guests in at the door." }}
      />
    </div>
  );
}

function AccountsSection({
  title,
  description,
  accounts,
  meId,
  add,
  canManage,
  empty,
}: {
  title: string;
  description: string;
  accounts: StaffAccount[];
  meId: string;
  add: typeof EVENT_ROLE.MANAGER | typeof EVENT_ROLE.CHECK_IN | null;
  canManage: (account: StaffAccount) => boolean;
  empty?: { title: string; hint: string };
}) {
  const headingId = `${title.toLowerCase().replace(/\W+/g, "-")}-heading`;
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id={headingId} className="text-lg font-semibold">
            {title}
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
        </div>
        {add && <AddAccountButton role={add} />}
      </div>

      {accounts.length === 0 && empty ? (
        <Card className="items-center py-12 text-center">
          <Users className="size-8 text-muted-foreground" aria-hidden />
          <div>
            <p className="font-medium">{empty.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{empty.hint}</p>
          </div>
        </Card>
      ) : (
        <Card className="gap-0 py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Username</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead className="hidden md:table-cell">Last changed</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((account) => {
                const isMe = account.id === meId;
                const manageable = account.managed && account.role !== EVENT_ROLE.OWNER && !isMe && canManage(account);
                return (
                  <TableRow key={account.id}>
                    <TableCell className="pl-4 font-medium">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        {account.role === EVENT_ROLE.OWNER ? (
                          <Crown className="size-4 text-gold" aria-hidden />
                        ) : (
                          account.role === EVENT_ROLE.MANAGER && <ShieldCheck className="size-4 text-olive" aria-hidden />
                        )}
                        {account.username}
                        {account.role === EVENT_ROLE.OWNER && <Badge variant="outline">Owner</Badge>}
                        {isMe && <Badge variant="secondary">You</Badge>}
                      </span>
                    </TableCell>
                    <TableCell>
                      {account.disabled ? (
                        <Badge variant="outline">Disabled</Badge>
                      ) : (
                        <Badge variant="success">Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <DateCell value={account.createdAt} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <DateCell value={account.updatedAt} time />
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      {manageable && (account.role === EVENT_ROLE.MANAGER || account.role === EVENT_ROLE.CHECK_IN) ? (
                        <AccountActions
                          user={{ id: account.id, username: account.username, disabled: account.disabled, role: account.role }}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </section>
  );
}
