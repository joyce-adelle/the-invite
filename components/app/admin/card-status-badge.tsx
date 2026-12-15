"use client";

import { useEvent } from "@/components/app/event-context";
import { Badge } from "@/components/ui/badge";
import type { CardStatus } from "@/types/guest";

const CARD: Record<CardStatus, { label: string; variant: "secondary" | "success" | "destructive" }> = {
  NOT_SENT: { label: "Not sent", variant: "secondary" },
  SENT: { label: "Sent", variant: "success" },
  FAILED: { label: "Failed", variant: "destructive" },
};

/** Whether the card was emailed. Nothing to say for an event that doesn't email cards. */
export function CardStatusBadge({ status }: { status: CardStatus }) {
  const { emailEnabled } = useEvent();
  if (!emailEnabled) return null;
  const { label, variant } = CARD[status];
  return <Badge variant={variant}>{label}</Badge>;
}
