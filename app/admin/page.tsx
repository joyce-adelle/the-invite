import { Suspense } from "react";

import { EventPicker } from "@/components/app/event-picker";
import InviteSkeleton from "@/components/app/invitation/invite-skeleton";
import { PublicShell } from "@/components/layout/public-shell";

export const metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

// /admin on its own: the events this person can administer (straight into it
// when there is one). Each event's pages are at /admin/<address>.
export default function AdminIndexPage() {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <Suspense fallback={<InviteSkeleton />}>
        <EventPicker area="admin" />
      </Suspense>
    </PublicShell>
  );
}
