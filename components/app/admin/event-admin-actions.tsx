"use client";

import { useState } from "react";
import { Loader2, Mail, MailX, Power, Send } from "lucide-react";

import { useAdminAction } from "@/components/app/admin/use-admin-action";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { Button } from "@/components/ui/button";
import { changeEventStatusAction, setEventEmailAction } from "@/lib/actions/admin";
import type { Event } from "@/lib/generated/prisma/client";

type Pending = { title: string; description: string; label: string; act: () => void } | null;

/** Publish or end the event, and switch email to guests, each after a confirmation. */
export function EventAdminActions({
  eventId,
  eventName,
  status,
  emailEnabled,
  seen,
}: {
  eventId: string;
  eventName: string;
  status: Event["status"];
  emailEnabled: boolean;
  seen: string;
}) {
  const { pending, run } = useAdminAction();
  const [confirm, setConfirm] = useState<Pending>(null);

  return (
    <div className="flex flex-wrap gap-2">
      {status !== "PUBLISHED" && (
        <Button
          disabled={pending}
          onClick={() =>
            setConfirm({
              title: status === "ARCHIVED" ? `Reopen ${eventName}?` : `Publish ${eventName}?`,
              description:
                status === "ARCHIVED"
                  ? "Guests can open its pages again, and its staff can change it again."
                  : "Guests can open its pages and ask for invitations, and its door opens.",
              label: status === "ARCHIVED" ? "Reopen" : "Publish",
              act: () => run(() => changeEventStatusAction(eventId, seen, "publish")),
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          {status === "ARCHIVED" ? "Reopen" : "Publish"}
        </Button>
      )}
      {status === "PUBLISHED" && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            setConfirm({
              title: `End ${eventName}?`,
              description: "Its pages become read-only for everyone, and guests are told it has ended. You can reopen it later.",
              label: "End event",
              act: () => run(() => changeEventStatusAction(eventId, seen, "end")),
            })
          }
        >
          <Power aria-hidden /> End
        </Button>
      )}
      {status !== "ARCHIVED" && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            setConfirm({
              title: emailEnabled ? "Stop emailing cards?" : "Email cards to guests?",
              description: emailEnabled
                ? "Approved guests won't be emailed their access card; the owner downloads and shares them."
                : "Guests who asked for an invitation are emailed their access card when they're approved, and again if their table changes. Guests a manager adds are never emailed; their cards are downloaded.",
              label: emailEnabled ? "Stop emailing" : "Start emailing",
              act: () => run(() => setEventEmailAction(eventId, seen, !emailEnabled)),
            })
          }
        >
          {emailEnabled ? <MailX aria-hidden /> : <Mail aria-hidden />}
          {emailEnabled ? "Email to guests: on" : "Email to guests: off"}
        </Button>
      )}
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm.title}
          description={confirm.description}
          confirmLabel={confirm.label}
          cancelLabel="Cancel"
          onConfirm={() => {
            confirm.act();
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}
