"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { approvePublishAction, declinePublishAction } from "@/lib/actions/admin";
import { PUBLISH_NOTE_MAX } from "@/lib/validation/card-look";

/** Publish the event, or decline with a note the owner will see. */
export function PublishDecision({ eventId, eventName, seen }: { eventId: string; eventName: string; seen: string }) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  function act(action: () => ReturnType<typeof approvePublishAction>) {
    startTransition(async () => {
      try {
        const result = await action();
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

  if (declining) {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => declinePublishAction(eventId, seen, note));
        }}
      >
        <label htmlFor={`note-${eventId}`} className="text-sm font-medium">
          What should the owner change?
        </label>
        <Textarea
          id={`note-${eventId}`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={PUBLISH_NOTE_MAX}
          rows={3}
          disabled={pending}
          autoFocus
        />
        <div className="flex gap-2">
          <Button type="submit" variant="destructive" disabled={pending || !note.trim()}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Decline
          </Button>
          <Button type="button" variant="outline" onClick={() => setDeclining(false)} disabled={pending}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => act(() => approvePublishAction(eventId, seen))} disabled={pending} aria-label={`Publish ${eventName}`}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
        Publish
      </Button>
      <Button variant="outline" onClick={() => setDeclining(true)} disabled={pending}>
        <X aria-hidden /> Decline…
      </Button>
    </div>
  );
}
