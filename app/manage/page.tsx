import { Suspense } from "react";

import { EventPicker } from "@/components/app/event-picker";
import InviteSkeleton from "@/components/app/invitation/invite-skeleton";
import { PublicShell } from "@/components/layout/public-shell";

export const metadata = {
  title: "Manage events",
  robots: { index: false, follow: false },
};

// /manage on its own: the events this person can manage (straight into it
// when there is one). Each event's pages are at /manage/<address>.
export default function ManageIndexPage() {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <Suspense fallback={<InviteSkeleton />}>
        <EventPicker area="manage" />
      </Suspense>
    </PublicShell>
  );
}
