"use client";

import { useState } from "react";
import { Loader2, RotateCw, Send, Trash2, X } from "lucide-react";

import { useAdminAction } from "@/components/app/admin/use-admin-action";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { CopyField } from "@/components/common/copy-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cancelInviteAction, deleteInviteAction, resendInviteAction, sendInviteAction, type InviteResult } from "@/lib/actions/admin";

type Sent = Extract<InviteResult, { ok: true }> & { email: string };

/** The link just made, shown once so it can also be sent another way. */
function SentDialog({ sent, onClose }: { sent: Sent | null; onClose: () => void }) {
  return (
    <Dialog open={sent !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{sent?.emailed ? "Invite sent" : "Invite made, email not sent"}</DialogTitle>
          <DialogDescription>
            {sent?.emailed
              ? `We emailed ${sent.email} a link. You can also send it yourself: it won't be shown again.`
              : `The email to ${sent?.email} couldn't be sent. Copy the link and send it yourself: it won't be shown again.`}
          </DialogDescription>
        </DialogHeader>
        {sent && <CopyField id="invite-link" label="Invite link" path="" value={sent.url} />}
      </DialogContent>
    </Dialog>
  );
}

export function SendInviteForm() {
  const { pending, run } = useAdminAction();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);

  return (
    <>
      <form
        className="flex max-w-lg flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const to = email;
          run(
            () => sendInviteAction(to),
            (result) => {
              if (result.ok && "url" in result) setSent({ ...result, email: to.trim().toLowerCase() });
              setEmail("");
            },
          );
        }}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <label htmlFor="invite-email" className="text-sm font-medium">
            Email to invite
          </label>
          <Input
            id="invite-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            autoComplete="off"
            disabled={pending}
          />
        </div>
        <Button type="submit" disabled={pending || !email.trim()}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send invite
        </Button>
      </form>
      <SentDialog sent={sent} onClose={() => setSent(null)} />
    </>
  );
}

export function InviteActions({
  id,
  email,
  canResend,
  canCancel,
  canDelete,
}: {
  id: string;
  email: string;
  canResend: boolean;
  canCancel: boolean;
  canDelete: boolean;
}) {
  const { pending, run } = useAdminAction();
  const [sent, setSent] = useState<Sent | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [confirmResend, setConfirmResend] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="flex justify-end gap-2">
      {canResend && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirmResend(true)} aria-label={`Send ${email}'s invite again`}>
          <RotateCw aria-hidden /> Send again
        </Button>
      )}
      {canDelete && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirmDelete(true)} aria-label={`Delete ${email}'s invite`}>
          <Trash2 aria-hidden /> Delete
        </Button>
      )}
      {canCancel && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirm(true)} aria-label={`Cancel ${email}'s invite`}>
          <X aria-hidden /> Cancel
        </Button>
      )}
      <ConfirmDialog
        open={confirmResend}
        onOpenChange={setConfirmResend}
        title={`Send ${email} a new link?`}
        description="We email a new link that works for another 14 days. The link they already have stops working."
        confirmLabel="Send new link"
        cancelLabel="Keep the old one"
        onConfirm={() => {
          setConfirmResend(false);
          run(() => resendInviteAction(id), (r) => r.ok && "url" in r && setSent({ ...r, email }));
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${email}'s invite?`}
        description="It goes from the list for good, and their address with it. You can invite them again later."
        confirmLabel="Delete invite"
        cancelLabel="Keep it"
        onConfirm={() => {
          setConfirmDelete(false);
          run(() => deleteInviteAction(id));
        }}
      />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Cancel ${email}'s invite?`}
        description="The link stops working. You can invite them again later."
        confirmLabel="Cancel invite"
        cancelLabel="Keep it"
        onConfirm={() => {
          setConfirm(false);
          run(() => cancelInviteAction(id));
        }}
      />
      <SentDialog sent={sent} onClose={() => setSent(null)} />
    </div>
  );
}
