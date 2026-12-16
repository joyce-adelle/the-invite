import { Suspense } from "react";

import { AdminEvent } from "@/components/app/admin/admin-event";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = { title: "Event · Admin", robots: { index: false, follow: false } };

export default function AdminEventPage({ params }: PageProps<"/admin/events/[id]">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminEvent params={params} />
    </Suspense>
  );
}
