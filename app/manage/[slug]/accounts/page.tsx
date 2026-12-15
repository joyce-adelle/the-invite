import { Suspense } from "react";

import { ListSkeleton } from "@/components/app/manage/list-skeleton";
import { StaffAccounts } from "@/components/app/manage/staff-accounts";

export const metadata = {
  title: "Staff accounts",
};

export default function ManageAccountsPage({ params }: PageProps<"/manage/[slug]/accounts">) {
  return (
    <Suspense fallback={<ListSkeleton label="Loading staff accounts" />}>
      <StaffAccounts params={params} />
    </Suspense>
  );
}
