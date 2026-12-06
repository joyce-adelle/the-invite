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
 * `reason` is why a send failed, for the admin to read; it never contains a secret.
 * NOT_EMAILED is a guest an admin added: nothing is sent, the admin downloads their card.
 */
export type CardDelivery =
    | { status: "SENT" }
    | { status: "FAILED"; reason: string }
    | { status: "NOT_EMAILED" };

export type InvitationResult = {
    /** The guest as they are now, including the card status after delivery. */
    guest: Guest;
    delivery: CardDelivery;
};