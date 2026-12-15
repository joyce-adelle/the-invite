import { Suspense } from "react";

import { Dashboard } from "@/components/app/manage/dashboard";
import { DashboardSkeleton } from "@/components/app/manage/dashboard-skeleton";

export default function ManageDashboardPage({ params, searchParams }: PageProps<"/manage/[slug]">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}
