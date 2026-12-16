import { Suspense } from "react";

import { AdminInvites } from "@/components/app/admin/admin-invites";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = { title: "Invites · Admin", robots: { index: false, follow: false } };

export default function AdminInvitesPage() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminInvites />
    </Suspense>
  );
}
