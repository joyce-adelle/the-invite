import { Suspense } from "react";

import { HostDetail } from "@/components/app/manage/hosts/host-detail";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = {
  title: "Host",
};

export default function ManageHostPage({ params }: PageProps<"/manage/[slug]/hosts/[id]">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading host" />}>
      <HostDetail params={params} />
    </Suspense>
  );
}
