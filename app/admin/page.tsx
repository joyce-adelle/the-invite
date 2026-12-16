import { Suspense } from "react";

import { AdminHome } from "@/components/app/admin/admin-home";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

// The platform Admin's own area (stage 7 builds it out). Signed out goes to sign
// in; anyone else gets "not found". Nothing renders before that check.
export default function AdminPage() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminHome />
    </Suspense>
  );
}
