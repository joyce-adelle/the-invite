"use client";

import Link from "next/link";

import { SupportForm } from "@/components/app/invitation/support-form";
import { useEvent } from "@/components/app/event-context";
import { buttonVariants } from "@/components/ui/button";
import { routes } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** Shown instead of the form when the host can't take any more guests. */
export function HostUnavailable() {
  const event = useEvent();
  return (
    <div role="status" className="flex flex-col items-center py-4 text-center">
      <h2 className="font-display text-3xl font-medium text-primary">
        We&apos;re no longer taking requests here
      </h2>
      <div aria-hidden className="mt-4 h-px w-12 bg-gold" />
      <p className="mt-5 max-w-sm text-pretty text-muted-foreground">
        Every place for this invitation has now been taken, so we can&apos;t accept new requests
        at the moment. Thank you for your interest.
      </p>
      <Link href={routes.event(event.slug)} className={cn(buttonVariants({ variant: "outline" }), "mt-8")}>
        Back to the start
      </Link>
      <SupportForm className="mt-10 w-full border-t pt-6" />
    </div>
  );
}
