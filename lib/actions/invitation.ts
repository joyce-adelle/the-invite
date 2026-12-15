"use server";

import { redirect, RedirectType } from "next/navigation";

import { handleInvitationRequest } from "@/lib/invitation-request";
import { routes } from "@/lib/routes";
import type { InvitationRequestState } from "@/types/invitation";

export async function submitInvitationRequest(
  _previous: InvitationRequestState,
  formData: FormData,
): Promise<InvitationRequestState> {
  const outcome = await handleInvitationRequest(formData.get("eventSlug"), formData);
  if ("state" in outcome) return outcome.state;

  // A saved request replaces the form in the history so Back doesn't return to
  // it; a duplicate name keeps it, so Back lets the guest fix what they typed.
  const { eventSlug, hostSlug, page } = outcome.goto;
  redirect(routes.invite(eventSlug, hostSlug, page), page === "received" ? RedirectType.replace : RedirectType.push);
}
