"use client";

import { useState } from "react";
import { KeyRound, Loader2, UserCheck, UserX } from "lucide-react";

import { useAdminAction } from "@/components/app/admin/use-admin-action";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { CopyField } from "@/components/common/copy-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resetOwnerPasswordAction, setOwnerDisabledAction } from "@/lib/actions/admin";

/** Reset an owner's password (shown once) or disable / enable them. */
export function OwnerActions({ eventId, owner }: { eventId: string; owner: { id: string; username: string; disabled: boolean } }) {
  const { pending, run } = useAdminAction();
  const [confirm, setConfirm] = useState<"reset" | "disable" | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm("reset")}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />} Reset password
      </Button>
      {owner.disabled ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setOwnerDisabledAction(eventId, owner.id, false))}>
          <UserCheck aria-hidden /> Enable
        </Button>
      ) : (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm("disable")}>
          <UserX aria-hidden /> Disable
        </Button>
      )}
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === "reset" ? `Reset ${owner.username}'s password?` : `Disable ${owner.username}?`}
          description={
            confirm === "reset"
              ? "They get a new password, shown to you once to pass on, and are signed out everywhere."
              : "They can't sign in until you enable them again, and are signed out everywhere now."
          }
          confirmLabel={confirm === "reset" ? "Reset password" : "Disable"}
          cancelLabel="Cancel"
          onConfirm={() => {
            if (confirm === "reset") run(() => resetOwnerPasswordAction(eventId, owner.id), (r) => "password" in r && setPassword(r.password));
            else run(() => setOwnerDisabledAction(eventId, owner.id, true));
            setConfirm(null);
          }}
        />
      )}
      <Dialog open={password !== null} onOpenChange={(open) => !open && setPassword(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{owner.username}&apos;s new password</DialogTitle>
            <DialogDescription>Pass it on now: it won&apos;t be shown again. They can sign in with it at their event&apos;s sign-in link.</DialogDescription>
          </DialogHeader>
          {password && <CopyField id={`password-${owner.id}`} label="New password" path="" value={password} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
