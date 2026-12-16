import { Suspense } from "react";

import { SignUpGate } from "@/components/app/sign-up/sign-up-gate";
import { PublicShell } from "@/components/layout/public-shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Create your event",
  robots: { index: false, follow: false },
};

export default function SignUpPage() {
  return (
    <PublicShell>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <SignUpGate />
      </Suspense>
    </PublicShell>
  );
}
