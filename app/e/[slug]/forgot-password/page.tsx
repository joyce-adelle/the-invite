import { Suspense } from "react";

import { ForgotPassword } from "@/components/app/manage/forgot-password";
import { PageHeader } from "@/components/common/page-header";
import { PublicShell } from "@/components/layout/public-shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata = {
  title: "Forgot your password?",
  robots: { index: false, follow: false },
};

// An event's owner who forgot their password: a code to their verified email,
// then a new password. Beside the event's sign-in page, outside the guest pages,
// so it works for a draft too; it says nothing about whether the event exists.
export default function ForgotPasswordPage({ params }: PageProps<"/e/[slug]/forgot-password">) {
  return (
    <PublicShell>
      <PageHeader
        variant="public"
        eyebrow="Staff sign in"
        title="Forgot your password?"
        description="Owners: we'll email a code to the address you signed up with. Managers and door staff: ask your event's owner to reset it on the Accounts page."
      />
      <div className="mt-10 rounded-2xl border border-border bg-card/60 p-6 shadow-sm sm:p-8">
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <Form params={params} />
        </Suspense>
      </div>
    </PublicShell>
  );
}

/** The event's address is part of the request, so it's read inside the Suspense boundary. */
async function Form({ params }: { params: PageProps<"/e/[slug]/forgot-password">["params"] }) {
  const { slug } = await params;
  return <ForgotPassword slug={slug} />;
}
