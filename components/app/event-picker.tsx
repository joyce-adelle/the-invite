import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { redirect } from "next/navigation";

import { SignOutButton } from "@/components/app/manage/sign-out-button";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { getCurrentSession } from "@/lib/session";
import { listEventsFor } from "@/lib/data/events";
import { atLeast, EVENT_ROLE, isPlatformSuperAdmin, type EventRole } from "@/lib/roles";
import { routes } from "@/lib/routes";

const ROLE_LABEL: Record<EventRole, string> = {
  [EVENT_ROLE.OWNER]: "Owner",
  [EVENT_ROLE.MANAGER]: "Manager",
  [EVENT_ROLE.CHECK_IN]: "Check-in",
};

/**
 * Where someone with no particular event in mind lands: the events they can
 * open, each leading to the right place for their role in it (the manage
 * pages, or the door for check-in staff). A platform Admin sees every event. With just one, they go straight in. Signed-out
 * visitors go to sign in, and a person with no events is told so.
 */
export async function EventPicker({ area }: { area: "manage" | "door" }) {
  const session = await getCurrentSession();
  if (!session) redirect(routes.login());

  const events = await listEventsFor(session.user);
  const platformAdmin = isPlatformSuperAdmin(session.user);
  const name = session.user.displayUsername ?? session.user.username ?? session.user.name;
  // The manage area lists only events they can manage; door staff of others are sent to the door list.
  const here = area === "manage" ? events.filter((e) => atLeast(e.role, EVENT_ROLE.MANAGER)) : events;
  if (here.length === 0 && area === "manage" && events.length > 0) redirect(routes.checkInHome);

  const open = (e: { slug: string; role: EventRole }) =>
    area === "manage" && atLeast(e.role, EVENT_ROLE.MANAGER) ? routes.manage(e.slug) : routes.checkIn(e.slug);
  if (here.length === 1) redirect(open(here[0]));

  return (
    <div className="space-y-6">
      <PageHeader
        variant="public"
        eyebrow={area === "manage" ? "Manage" : "Check-in"}
        title={here.length === 0 ? "No events yet" : "Choose an event"}
        description={
          here.length === 0
            ? "This account isn't part of any event. Ask the event's organiser to add you."
            : platformAdmin
              ? "As an Admin you can open any event."
              : "You work at more than one event."
        }
      />
      {here.length > 0 && (
        <ul className="grid gap-3">
          {here.map((e) => (
            <li key={e.slug}>
              <Link
                href={open(e)}
                className="group flex items-center justify-between gap-4 rounded-xl border border-gold/30 bg-card/90 px-5 py-4 shadow-xs transition-all outline-none hover:border-gold hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/40"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg font-medium text-primary">{e.name}</span>
                  {e.status === "DRAFT" && <Badge variant="outline">Draft</Badge>}
                  {e.status === "ARCHIVED" && <Badge variant="outline">Ended</Badge>}
                  <Badge variant="secondary">{platformAdmin ? "Admin" : ROLE_LABEL[e.role]}</Badge>
                </span>
                <ArrowRight aria-hidden className="size-4 shrink-0 text-gold transition-transform group-hover:translate-x-1" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {platformAdmin && area === "manage" && (
        <p className="text-center text-sm">
          <Link href={routes.adminHome} className="font-medium text-primary underline underline-offset-2">
            Events waiting to be published
          </Link>
        </p>
      )}
      <div className="flex justify-center">
        <SignOutButton name={name} />
      </div>
    </div>
  );
}
