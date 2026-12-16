import { Badge } from "@/components/ui/badge";
import type { Event } from "@/lib/generated/prisma/client";

const LABEL = { DRAFT: "Draft", PUBLISHED: "Live", ARCHIVED: "Ended" } as const;

export function EventStatusBadge({ status, waiting = false }: { status: Event["status"]; waiting?: boolean }) {
  if (status === "DRAFT" && waiting) return <Badge variant="secondary">Waiting</Badge>;
  return <Badge variant={status === "PUBLISHED" ? "success" : "outline"}>{LABEL[status]}</Badge>;
}
