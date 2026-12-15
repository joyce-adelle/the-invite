import { Suspense } from "react";

import { EventSettings } from "@/components/app/manage/event-settings";
import { ListSkeleton } from "@/components/app/manage/list-skeleton";

export const metadata = {
  title: "Event settings",
};

export default function ManageSettingsPage({ params }: PageProps<"/manage/[slug]/settings">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading event settings" />}>
      <EventSettings params={params} />
    </Suspense>
  );
}
