import { Suspense } from "react";

import { EventPicker } from "@/components/app/event-picker";
import InviteSkeleton from "@/components/app/invitation/invite-skeleton";
import { PublicShell } from "@/components/layout/public-shell";

export const metadata = {
  title: "Check-in",
  robots: { index: false, follow: false },
};

// /check-in on its own: the events this person works the door at (straight into
// it when there is one). A guest's QR code is /check-in/<code>, and each event's
// door pages are at /check-in/event/<address>.
export default function CheckInIndexPage() {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <Suspense fallback={<InviteSkeleton />}>
        <EventPicker area="door" />
      </Suspense>
    </PublicShell>
  );
}
