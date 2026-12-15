import { EventProvider } from "@/components/app/event-context";
import { EventStatusNotice } from "@/components/app/event-status-notice";
import { eventAllowsWrites } from "@/lib/event-access";
import { toClientEvent } from "@/lib/client-event";
import { requireEventRole } from "@/lib/admin-session";
import { EVENT_ROLE } from "@/lib/roles";

/**
 * Gives an event's door pages their event, once the person is known to work at
 * it (anyone with a role there may check guests in). Anyone else is sent to sign
 * in, or to "not found".
 */
export async function CheckInFrame({
  params,
  children,
}: {
  params: LayoutProps<"/check-in/event/[slug]">["params"];
  children: React.ReactNode;
}) {
  const { slug } = await params;
  const { event, user } = await requireEventRole(slug, EVENT_ROLE.CHECK_IN);
  return (
    <EventProvider event={toClientEvent(event)}>
      <EventStatusNotice status={event.status} canWrite={eventAllowsWrites(event, user)} />
      {children}
    </EventProvider>
  );
}
