"use server";

import { getPublicEvent } from "@/lib/data/events";
import { createSupportRequest } from "@/lib/data/support";
import { isEventSlug } from "@/lib/validation/event";
import { parseSupportRequest } from "@/lib/validation/support";
import type { SupportRequestState } from "@/types/support";

const SAVE_FAILED = "We couldn't send your message. Please try again.";
const NOT_TAKING = "This event isn't taking messages any more.";

/**
 * Public: no session, so everything is validated here. The event is the one at
 * the address in the form, and only a live one takes messages (a draft or an
 * ended event doesn't). The response never depends on whether the name or
 * email belongs to a guest, and database errors are logged, never shown.
 */
export async function submitSupportRequest(
  _previous: SupportRequestState,
  formData: FormData,
): Promise<SupportRequestState> {
  const parsed = parseSupportRequest({
    name: formData.get("name"),
    email: formData.get("email"),
    issueType: formData.get("issueType"),
    message: formData.get("message"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: parsed.fieldErrors };

  try {
    const slug = formData.get("eventSlug");
    const event = isEventSlug(slug) ? await getPublicEvent(slug) : null;
    if (!event || event.status !== "PUBLISHED") return { status: "error", message: NOT_TAKING };
    await createSupportRequest(event.id, parsed.data);
    return { status: "success" };
  } catch (error) {
    console.error("Support request failed", error);
    return { status: "error", message: SAVE_FAILED };
  }
}
