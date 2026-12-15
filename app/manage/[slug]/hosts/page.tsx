import { Suspense } from "react";

import { HostsOverview } from "@/components/app/manage/hosts/hosts-overview";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = {
  title: "Hosts",
};

export default function ManageHostsPage({ params }: PageProps<"/manage/[slug]/hosts">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading hosts" />}>
      <HostsOverview params={params} />
    </Suspense>
  );
}
