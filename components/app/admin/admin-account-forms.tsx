"use client";

import { useState } from "react";
import { KeyRound, Loader2, UserCheck, UserPlus, UserX } from "lucide-react";

import { useAdminAction } from "@/components/app/admin/use-admin-action";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { CopyField } from "@/components/common/copy-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addAdminAction, resetAdminPasswordAction, setAdminDisabledAction } from "@/lib/actions/admin";

/** A password, shown once with Copy. */
function PasswordDialog({ who, password, onClose }: { who: string; password: string | null; onClose: () => void }) {
  return (
    <Dialog open={password !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{who}&apos;s password</DialogTitle>
          <DialogDescription>Pass it on now: it won&apos;t be shown again. They sign in at /login, leaving the Event field empty.</DialogDescription>
        </DialogHeader>
        {password && <CopyField id="admin-password" label="Password" path="" value={password} />}
      </DialogContent>
    </Dialog>
  );
}

export function AddAdminForm() {
  const { pending, run } = useAdminAction();
  const [username, setUsername] = useState("");
  const [made, setMade] = useState<{ who: string; password: string } | null>(null);

  return (
    <>
      <form
        className="flex max-w-lg flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const who = username.trim();
          run(() => addAdminAction(who), (r) => {
            if (r.ok && "password" in r) setMade({ who, password: r.password });
            setUsername("");
          });
        }}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <label htmlFor="admin-username" className="text-sm font-medium">
            New Admin&apos;s username
          </label>
          <Input
            id="admin-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={pending}
          />
        </div>
        <Button type="submit" disabled={pending || !username.trim()}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />} Add Admin
        </Button>
      </form>
      <PasswordDialog who={made?.who ?? ""} password={made?.password ?? null} onClose={() => setMade(null)} />
    </>
  );
}

export function AdminAccountActions({ admin, isYou }: { admin: { id: string; username: string; disabled: boolean }; isYou: boolean }) {
  const { pending, run } = useAdminAction();
  const [confirm, setConfirm] = useState<"reset" | "disable" | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  return (
    <div className="flex justify-end gap-2">
      {!isYou && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm("reset")} aria-label={`Reset ${admin.username}'s password`}>
          <KeyRound aria-hidden /> Reset password
        </Button>
      )}
      {admin.disabled ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setAdminDisabledAction(admin.id, false))} aria-label={`Enable ${admin.username}`}>
          <UserCheck aria-hidden /> Enable
        </Button>
      ) : (
        !isYou && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm("disable")} aria-label={`Disable ${admin.username}`}>
            <UserX aria-hidden /> Disable
          </Button>
        )
      )}
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === "reset" ? `Reset ${admin.username}'s password?` : `Disable ${admin.username}?`}
          description={
            confirm === "reset"
              ? "They get a new password, shown to you once, and are signed out everywhere."
              : "They can't sign in until enabled again, and are signed out everywhere now."
          }
          confirmLabel={confirm === "reset" ? "Reset password" : "Disable"}
          cancelLabel="Cancel"
          onConfirm={() => {
            if (confirm === "reset") run(() => resetAdminPasswordAction(admin.id), (r) => r.ok && "password" in r && setPassword(r.password));
            else run(() => setAdminDisabledAction(admin.id, true));
            setConfirm(null);
          }}
        />
      )}
      <PasswordDialog who={admin.username} password={password} onClose={() => setPassword(null)} />
    </div>
  );
}
