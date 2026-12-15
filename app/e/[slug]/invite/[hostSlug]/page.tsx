import InviteContent from "@/components/app/invitation/invite-content";
import InviteSkeleton from "@/components/app/invitation/invite-skeleton";
import { PublicShell } from "@/components/layout/public-shell";
import { Suspense } from "react";

export const metadata = {
  title: "Request your invitation",
};

export default function InvitePage({ params }: PageProps<"/e/[slug]/invite/[hostSlug]">) {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <Suspense fallback={<InviteSkeleton />}>
        <InviteContent params={params} />
      </Suspense>
    </PublicShell>
  );
}
