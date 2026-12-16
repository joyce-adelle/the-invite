import { Suspense } from "react";

import { ListSkeleton } from "@/components/app/manage/list-skeleton";
import { EventSetup } from "@/components/app/manage/setup/event-setup";

export const metadata = {
  title: "Set up your event",
};

export default function ManageSetupPage({ params, searchParams }: PageProps<"/manage/[slug]/setup">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading your event's setup" />}>
      <EventSetup params={params} searchParams={searchParams} />
    </Suspense>
  );
}
