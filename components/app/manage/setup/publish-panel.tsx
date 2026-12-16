"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { useEvent } from "@/components/app/event-context";
import { Button } from "@/components/ui/button";
import { requestPublishAction } from "@/lib/actions/event-settings";

/** Asking the platform Admin to publish the draft, or taking the request back. */
export function PublishPanel({ requestedAt, note, canWrite }: { requestedAt: string | null; note: string | null; canWrite: boolean }) {
  const { slug } = useEvent();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function send(withdraw: boolean) {
    startTransition(async () => {
      try {
        const result = await requestPublishAction(slug, withdraw);
        if (!result.ok) {
          toast.error(result.message, { duration: 8000 });
          return;
        }
        toast.success(result.message);
        router.refresh();
      } catch {
        toast.error("We couldn't reach the server. Check your connection and try again.", { duration: 8000 });
      }
    });
  }

  if (requestedAt) {
    return (
      <div className="space-y-3 rounded-xl border border-gold/40 bg-secondary/60 p-4" role="status">
        <p className="flex items-start gap-2 text-sm">
          <Clock className="mt-0.5 size-4 shrink-0 text-olive" aria-hidden />
          <span>
            <span className="font-medium">Waiting for approval</span> since {requestedAt}. We&apos;ll publish it once we&apos;ve had a
            look. You can still change things meanwhile.
          </span>
        </p>
        <Button variant="outline" size="sm" onClick={() => send(true)} disabled={pending || !canWrite}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Take the request back
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {note && (
        <div role="status" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <span className="font-medium">Not published yet.</span> {note}
        </div>
      )}
      <Button size="lg" onClick={() => send(false)} disabled={pending || !canWrite}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
        {note ? "Ask again" : "Ask to publish"}
      </Button>
      <p className="text-sm text-muted-foreground">
        During the beta we look at every event before it opens to guests. You&apos;ll see here when it&apos;s live.
      </p>
    </div>
  );
}
