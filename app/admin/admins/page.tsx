import { Suspense } from "react";

import { AdminAdmins } from "@/components/app/admin/admin-admins";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = { title: "Admins · Admin", robots: { index: false, follow: false } };

export default function AdminAdminsPage() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminAdmins />
    </Suspense>
  );
}
