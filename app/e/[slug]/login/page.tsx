import { Suspense } from "react";

import { LoginGate } from "@/components/app/manage/login-gate";
import { PublicShell } from "@/components/layout/public-shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

// The event's own sign-in page: its owner and staff sign in with just their
// username and password, without typing the event's address. Outside the
// guest pages' layout, so it works for a draft too (and says nothing about
// whether an event exists at this address).
export default function EventLoginPage({ params, searchParams }: PageProps<"/e/[slug]/login">) {
  return (
    <PublicShell>
      <Suspense fallback={<Skeleton className="h-80 w-full" />}>
        <LoginGate searchParams={searchParams} eventParams={params} />
      </Suspense>
    </PublicShell>
  );
}
