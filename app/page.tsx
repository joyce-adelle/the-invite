import Link from "next/link";

import { PageHeader } from "@/components/common/page-header";
import { PublicShell } from "@/components/layout/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

// There is no list of events here on purpose: an event's invitation pages are
// reached by the address its organiser shares (/e/<address>), and a draft
// must stay private until it is published.
export default function Home() {
  return (
    <PublicShell className="justify-start sm:justify-center">
      <PageHeader
        variant="public"
        eyebrow="Invitations for your event"
        title="TheInvite"
        description="If you were sent an invitation link, please open it from your message. Event staff can sign in below."
      />
      <div className="mt-10 flex justify-center">
        <Link href={routes.login()} className={cn(buttonVariants({ variant: "outline" }))}>
          Staff sign in
        </Link>
      </div>
    </PublicShell>
  );
}
