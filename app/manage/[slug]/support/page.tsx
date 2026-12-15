import { Suspense } from "react";

import { ListSkeleton } from "@/components/app/manage/list-skeleton";
import { SupportRequests } from "@/components/app/manage/support-requests";

export const metadata = {
  title: "Help requests",
};

export default function ManageSupportPage({ params, searchParams }: PageProps<"/manage/[slug]/support">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading help requests" />}>
      <SupportRequests params={params} searchParams={searchParams} />
    </Suspense>
  );
}
