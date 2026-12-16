import { Suspense } from "react";

import { SignUpGate } from "@/components/app/sign-up/sign-up-gate";
import { PublicShell } from "@/components/layout/public-shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Create your event",
  robots: { index: false, follow: false },
  // The invite's token is in the address: never send it on to another site.
  referrer: "no-referrer" as const,
};

export default function SignUpPage({ searchParams }: PageProps<"/signup">) {
  return (
    <PublicShell>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <SignUpGate searchParams={searchParams} />
      </Suspense>
    </PublicShell>
  );
}
