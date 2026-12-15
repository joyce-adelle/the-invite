import { Suspense } from "react";

import { LoginGate } from "@/components/app/manage/login-gate";
import { PublicShell } from "@/components/layout/public-shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Staff sign in",
  robots: { index: false, follow: false },
};

export default function ManageLoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <PublicShell>
      <Suspense fallback={<Skeleton className="h-80 w-full" />}>
        <LoginGate searchParams={searchParams} />
      </Suspense>
    </PublicShell>
  );
}
