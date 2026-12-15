import { EventProvider } from "@/components/app/event-context";
import { toClientEvent } from "@/lib/client-event";
import { CheckInPanel } from "@/components/app/check-in/check-in-panel";
import { InvalidInvitation } from "@/components/app/check-in/invalid-invitation";
import { RestrictedAccess } from "@/components/app/check-in/restricted-access";
import { StaffBar } from "@/components/app/check-in/staff-bar";
import { getAccessIn, getCurrentSession } from "@/lib/admin-session";
import { getCheckInView } from "@/lib/data/check-in";
import { getEventOfCheckInToken } from "@/lib/data/events";
import { atLeast, EVENT_ROLE } from "@/lib/roles";

/**
 * The page behind a guest's QR code, which carries no event: the code alone
 * says which event it belongs to. Who is looking comes first: nothing about the
 * guest is read, let alone shown, until the session is verified as someone who
 * works at THAT event (any role there may check guests in). Everyone else sees
 * the same page for every address: a stranger, someone signed in to a different
 * event, and a code that belongs to nobody, so it doesn't say whether a code is
 * real or whose it is.
 */
export async function CheckInContent({
  params,
}: {
  params: PageProps<"/check-in/[token]">["params"];
}) {
  const { token } = await params;

  const event = await getEventOfCheckInToken(token);
  const access = event ? await getAccessIn(event, EVENT_ROLE.CHECK_IN) : null;
  if (!access) return <RestrictedAccess token={token} signedIn={(await getCurrentSession()) !== null} />;

  const guest = await getCheckInView(access.event.id, token);
  const canManage = atLeast(access.role, EVENT_ROLE.ADMIN);

  return (
    <EventProvider event={toClientEvent(access.event)}>
      <StaffBar user={access.user} role={access.role} slug={access.event.slug} />
      {guest ? (
        <CheckInPanel token={token} initial={guest} canManage={canManage} />
      ) : (
        <InvalidInvitation canManage={canManage} slug={access.event.slug} />
      )}
    </EventProvider>
  );
}
