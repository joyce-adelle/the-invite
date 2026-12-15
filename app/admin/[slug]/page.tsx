import { Suspense } from "react";

import { Dashboard } from "@/components/app/admin/dashboard";
import { DashboardSkeleton } from "@/components/app/admin/dashboard-skeleton";

export default function AdminDashboardPage({ params, searchParams }: PageProps<"/admin/[slug]">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}
