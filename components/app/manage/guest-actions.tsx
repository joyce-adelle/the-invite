"use client";

import { useState, useTransition } from "react";
import {
  ArrowRightLeft,
  Ban,
  Check,
  Loader2,
  MailPlus,
  MoreHorizontal,
  Pencil,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useEvent } from "@/components/app/event-context";
import { ChangeTableDialog } from "@/components/app/manage/change-table-dialog";
import { ConfirmDialog } from "@/components/app/manage/confirm-dialog";
import { DownloadCardButton } from "@/components/app/manage/download-card-button";
import { GuestFormDialog } from "@/components/app/manage/guest-form-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  approveGuestAction,
  cancelGuestAction,
  changeGuestTableAction,
  rejectGuestAction,
  resendAccessCardAction,
  type ManageActionResult,
} from "@/lib/actions/guests";
import { CardStatus, GuestStatus, type ListedGuest } from "@/types/guest";
import type { TableOccupancy } from "@/types/hosts";

type OpenDialog = "reject" | "cancel" | "table" | "edit" | null;

function isRedirectError(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * Row actions. Only the buttons that make sense for the guest's current status
 * are shown, and every result (success or failure) is reported in a toast.
 */
export function GuestActions({
  guest,
  tables,
  hosts,
}: {
  guest: ListedGuest;
  tables: TableOccupancy[];
  hosts: { id: string; name: string }[];
}) {
  const { slug, emailEnabled } = useEvent();
  const [busy, startTransition] = useTransition();
  const [running, setRunning] = useState<string | null>(null);
  const [dialog, setDialog] = useState<OpenDialog>(null);

  function perform(
    name: string,
    action: () => Promise<ManageActionResult>,
    onSuccess?: () => void,
  ) {
    setRunning(name);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          toast.error(result.message, { duration: 8000 });
          return;
        }
        // A notice means the main job is done but something needs attention
        // (such as an email that didn't go out), so it stays up longer.
        if (result.notice) toast.warning(result.message, { duration: 12000 });
        else toast.success(result.message);
        onSuccess?.();
      } catch (error) {
        // An expired session makes the action redirect to the login page. The
        // router is already navigating there, so there's nothing to report.
        if (isRedirectError(error)) return;
        toast.error(
          "We couldn't reach the server. Check your connection and try again.",
          {
            duration: 8000,
          },
        );
      } finally {
        setRunning(null);
      }
    });
  }

  const editDialog = (
    <GuestFormDialog
      mode="edit"
      open={dialog === "edit"}
      onOpenChange={(open) => setDialog(open ? "edit" : null)}
      guest={guest}
      hosts={hosts}
    />
  );

  if (guest.status === GuestStatus.APPROVED) {
    return (
      <div className="flex items-center justify-end gap-2">
        <DownloadCardButton guest={guest} disabled={busy} />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={busy}
              aria-label={`Actions for ${guest.name}`}
            >
              {busy ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <MoreHorizontal aria-hidden />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDialog("edit")}>
              <Pencil aria-hidden /> Edit details
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setDialog("table")}>
              <ArrowRightLeft aria-hidden /> Change table
            </DropdownMenuItem>
            {/* An event that doesn't email cards has nothing to send: its cards are downloaded. */}
            {emailEnabled && (
              <DropdownMenuItem
                onSelect={() =>
                  perform("resend", () => resendAccessCardAction(slug, guest.id))
                }
              >
                <MailPlus aria-hidden />
                {guest.cardStatus === CardStatus.NOT_SENT
                  ? "Send access card"
                  : "Resend access card"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setDialog("cancel")}
            >
              <Ban aria-hidden /> Cancel invitation
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {editDialog}

        <ChangeTableDialog
          open={dialog === "table"}
          onOpenChange={(open) => setDialog(open ? "table" : null)}
          guest={guest}
          tables={tables}
          busy={busy}
          onSubmit={(tableNumber) =>
            perform(
              "table",
              () => changeGuestTableAction(slug, guest.id, tableNumber),
              () => setDialog(null),
            )
          }
        />

        <ConfirmDialog
          open={dialog === "cancel"}
          onOpenChange={(open) => setDialog(open ? "cancel" : null)}
          title={`Cancel ${guest.name}'s invitation?`}
          description="Their seat and place with the host are freed straight away, and the table can go to someone else. The record is kept, you can approve them again later, and they are not emailed."
          confirmLabel="Cancel invitation"
          cancelLabel="Keep invitation"
          onConfirm={() => perform("cancel", () => cancelGuestAction(slug, guest.id))}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:justify-end">
      <Button
        size="sm"
        onClick={() => perform("approve", () => approveGuestAction(slug, guest.id))}
        disabled={busy}
      >
        {running === "approve" ? (
          <Loader2 className="animate-spin" aria-hidden />
        ) : (
          <Check aria-hidden />
        )}
        Approve
      </Button>

      {guest.status === GuestStatus.PENDING && (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDialog("reject")}
            disabled={busy}
          >
            {running === "reject" ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <X aria-hidden />
            )}
            Reject
          </Button>
          <ConfirmDialog
            open={dialog === "reject"}
            onOpenChange={(open) => setDialog(open ? "reject" : null)}
            title={`Reject ${guest.name}'s request?`}
            description="No email is sent to them. You can still approve the request later."
            confirmLabel="Reject request"
            cancelLabel="Go back"
            onConfirm={() => perform("reject", () => rejectGuestAction(slug, guest.id))}
          />
        </>
      )}

      <Button
        variant="outline"
        size="sm"
        onClick={() => setDialog("edit")}
        disabled={busy}
        aria-label={`Edit details for ${guest.name}`}
      >
        <Pencil aria-hidden />
        <span className="sm:sr-only">Edit</span>
      </Button>
      {editDialog}
    </div>
  );
}
