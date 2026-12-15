import { PhysicalCheckIn } from "@/components/app/check-in/physical-check-in";
import { StaffBar } from "@/components/app/check-in/staff-bar";
import { requireCheckIn } from "@/lib/admin-session";
import { listHostsForCards } from "@/lib/data/physical-check-in";
import { getCurrentEvent } from "@/lib/data/events";

/** Counting in guests with printed cards, for door staff and admins. */
export async function PrintedCards() {
  const { user, role } = await requireCheckIn();
  const hosts = await listHostsForCards((await getCurrentEvent()).id);
  return (
    <>
      <StaffBar user={user} role={role} />
      <PhysicalCheckIn hosts={hosts} />
    </>
  );
}
