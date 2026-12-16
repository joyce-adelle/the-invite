import { Suspense } from "react";

import { AdminHome } from "@/components/app/admin/admin-home";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

// The platform Admin's own area (stage 7 builds it out). Signed out goes to sign
// in; anyone else gets "not found". Only the loading skeleton is sent before that
// check (the shell streams first, as on every manage page); nothing is read before it.
export default function AdminPage() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminHome />
    </Suspense>
  );
}
