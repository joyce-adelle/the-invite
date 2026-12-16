import Link from "next/link";
import { Building2, Settings, Users } from "lucide-react";

import { formatDateTime } from "@/lib/format-date";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SignOutButton } from "@/components/app/manage/sign-out-button";
import {
  SupportNotifications,
  type SupportNotificationItem,
} from "@/components/app/manage/support-notifications";
import { ManageShell } from "@/components/layout/manage-shell";
import { EventProvider } from "@/components/app/event-context";
import { EventStatusNotice } from "@/components/app/event-status-notice";
import { eventAllowsWrites } from "@/lib/event-access";
import { toClientEvent } from "@/lib/client-event";
import { requireEventRole } from "@/lib/session";
import { routes } from "@/lib/routes";
import { EVENT_ROLE } from "@/lib/roles";
import { getSupportNotifications } from "@/lib/data/support";
import { SUPPORT_ISSUE_SHORT_LABELS } from "@/lib/support";

/** Open help requests for the header bell. A failure here must not take the whole panel down. */
async function loadNotifications(eventId: string, timeZone: string): Promise<{
  open: number;
  latest: SupportNotificationItem[];
} | null> {
  try {
    const { open, latest } = await getSupportNotifications(eventId);
    return {
      open,
      latest: latest.map((request) => ({
        id: request.id,
        name: request.name,
        email: request.email,
        issue: SUPPORT_ISSUE_SHORT_LABELS[request.issueType],
        message: request.message,
        receivedAt: formatDateTime(request.createdAt, timeZone),
      })),
    };
  } catch (error) {
    console.error("Loading help request notifications failed", error);
    return null;
  }
}

/**
 * The page chrome for the event at `slug`. Renders only for a signed-in
 * manager of that event; anyone else is sent to sign in, to the door pages, or
 * (a stranger to the event) to "not found". The event goes to every client
 * component beneath it.
 */
export async function ManageFrame({ slug, children }: { slug: string; children: React.ReactNode }) {
  const { user, role, event } = await requireEventRole(slug, EVENT_ROLE.MANAGER);
  const notifications = await loadNotifications(event.id, event.timeZone);
  return (
    <EventProvider event={toClientEvent(event)}>
      <ManageShell
        eventName={event.name}
        actions={
          <div className="flex items-center gap-3">
            {role === EVENT_ROLE.OWNER && (
              <Link
                href={routes.manageHosts(slug)}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "text-muted-foreground",
                )}
              >
                <Building2 aria-hidden />
                <span className="hidden md:inline">Hosts</span>
                <span className="sr-only md:hidden">Hosts</span>
              </Link>
            )}
            {role === EVENT_ROLE.OWNER && (
              <Link
                href={routes.manageSettings(slug)}
                className={cn(
                  buttonVariants({ variant: "ghost", size: "sm" }),
                  "text-muted-foreground",
                )}
              >
                <Settings aria-hidden />
                <span className="hidden md:inline">Settings</span>
                <span className="sr-only md:hidden">Settings</span>
              </Link>
            )}
            <Link
              href={routes.manageAccounts(slug)}
              className={cn(
                buttonVariants({ variant: "ghost", size: "sm" }),
                "text-muted-foreground",
              )}
            >
              <Users aria-hidden />
              <span className="hidden md:inline">Staff accounts</span>
              <span className="sr-only md:hidden">Staff accounts</span>
            </Link>
            <SupportNotifications notifications={notifications} />
            <SignOutButton
              name={user.displayUsername ?? user.username ?? user.name}
              event={slug}
            />
          </div>
        }
      >
        <EventStatusNotice
          status={event.status}
          canWrite={eventAllowsWrites(event, user)}
          owner={
            role === EVENT_ROLE.OWNER
              ? { setupHref: routes.manageSetup(slug, "publish"), waiting: event.publishRequestedAt !== null, note: event.publishNote }
              : undefined
          }
        />
        {children}
      </ManageShell>
    </EventProvider>
  );
}
