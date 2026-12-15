import { PhysicalCheckIn } from "@/components/app/check-in/physical-check-in";
import { StaffBar } from "@/components/app/check-in/staff-bar";
import { requireEventRole } from "@/lib/admin-session";
import { EVENT_ROLE } from "@/lib/roles";
import { listHostsForCards } from "@/lib/data/physical-check-in";

/** Counting in guests with printed cards, for door staff and admins. */
export async function PrintedCards({ params }: { params: PageProps<"/check-in/event/[slug]/printed">["params"] }) {
  const { slug } = await params;
  const { user, role, event } = await requireEventRole(slug, EVENT_ROLE.CHECK_IN);
  const hosts = await listHostsForCards(event.id);
  return (
    <>
      <StaffBar user={user} role={role} slug={slug} />
      <PhysicalCheckIn hosts={hosts} />
    </>
  );
}
