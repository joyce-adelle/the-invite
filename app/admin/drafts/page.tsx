import { Suspense } from "react";

import { AdminDrafts } from "@/components/app/admin/admin-drafts";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = { title: "Old drafts · Admin", robots: { index: false, follow: false } };

export default function AdminDraftsPage() {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminDrafts />
    </Suspense>
  );
}
