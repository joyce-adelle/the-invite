import { Suspense } from "react";

import { AdminEvents } from "@/components/app/admin/admin-events";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = { title: "Events · Admin", robots: { index: false, follow: false } };

export default function AdminEventsPage({ searchParams }: PageProps<"/admin/events">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading" />}>
      <AdminEvents searchParams={searchParams} />
    </Suspense>
  );
}
