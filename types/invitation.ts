import { Guest } from "./guest";
import { InvitationRequestFieldErrors } from "@/lib/validation/invitation";

/** What the request form shows. A saved request or a duplicate name moves to a page of its own instead. */
export type InvitationRequestState =
    | { status: "idle" }
    | {
        status: "error";
        /** Page-level problem rather than a field one. */
        message?: string;
        /** Set when the host can't take requests at all, so the form should go away. */
        hostFull?: boolean;
        fieldErrors?: InvitationRequestFieldErrors;
    };

/**
 * `reason` is why a send failed, for the manager to read; it never contains a secret.
 * NOT_EMAILED: nothing is sent and the manager downloads the card instead, because the
 * guest was added by a manager (MANAGER_ADDED) or the event doesn't email cards (EMAIL_OFF).
 */
export type CardDelivery =
    | { status: "SENT" }
    | { status: "FAILED"; reason: string }
    | { status: "NOT_EMAILED"; reason: "MANAGER_ADDED" | "EMAIL_OFF" };

export type InvitationResult = {
    /** The guest as they are now, including the card status after delivery. */
    guest: Guest;
    delivery: CardDelivery;
};