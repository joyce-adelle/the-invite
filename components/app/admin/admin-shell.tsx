import Link from "next/link";

import { SignOutButton } from "@/components/app/manage/sign-out-button";
import { ManageShell } from "@/components/layout/manage-shell";
import { buttonVariants } from "@/components/ui/button";
import { routes } from "@/lib/routes";
import { requirePlatformAdmin } from "@/lib/session";
import { cn } from "@/lib/utils";

const MENU = [
  { key: "overview", label: "Overview", href: routes.adminHome },
  { key: "events", label: "Events", href: routes.adminEvents() },
  { key: "invites", label: "Invites", href: routes.adminInvites },
  { key: "admins", label: "Admins", href: routes.adminAdmins },
  { key: "drafts", label: "Old drafts", href: routes.adminDrafts },
] as const;
export type AdminSection = (typeof MENU)[number]["key"];

/**
 * Every console page: checks for an active platform Admin before anything is
 * read or shown (signed out goes to sign in, anyone else gets "not found"),
 * then gives the page the console's header and menu.
 */
export async function AdminShell({ current, children }: { current: AdminSection; children: React.ReactNode }) {
  const session = await requirePlatformAdmin();
  return (
    <ManageShell
      eventName="TheInvite"
      label="Admin"
      actions={
        <div className="flex items-center gap-1 sm:gap-3">
          <nav aria-label="Admin" className="hidden items-center gap-0.5 md:flex">
            {MENU.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.key === current ? "page" : undefined}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  item.key === current ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <SignOutButton name={session.user.displayUsername ?? session.user.username ?? session.user.name} />
        </div>
      }
    >
      {/* On a phone the menu sits under the header and scrolls sideways. */}
      <nav aria-label="Admin" className="-mx-4 -mt-4 mb-6 flex gap-1 overflow-x-auto border-b px-4 pb-2 md:hidden">
        {MENU.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            aria-current={item.key === current ? "page" : undefined}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "shrink-0",
              item.key === current ? "bg-muted text-foreground" : "text-muted-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {children}
    </ManageShell>
  );
}
