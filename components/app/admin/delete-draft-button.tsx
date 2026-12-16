"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";

import { useAdminAction } from "@/components/app/admin/use-admin-action";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { Button } from "@/components/ui/button";
import { deleteOldDraftAction } from "@/lib/actions/admin";

export function DeleteDraftButton({ eventId, name, seen }: { eventId: string; name: string; seen: string }) {
  const { pending, run } = useAdminAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm(true)} aria-label={`Delete ${name}`}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Delete
      </Button>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${name}?`}
        description="The draft, its tables, hosts and staff accounts are removed for good, and its address becomes free. This can't be undone."
        confirmLabel="Delete draft"
        cancelLabel="Keep it"
        onConfirm={() => {
          setConfirm(false);
          run(() => deleteOldDraftAction(eventId, seen));
        }}
      />
    </>
  );
}
