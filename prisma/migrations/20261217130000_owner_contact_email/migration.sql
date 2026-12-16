-- An event's owner gives a real email address when they sign up (stage 5). It
-- isn't how they sign in: like all staff they have a username in their event and
-- a placeholder `email`, so the same person can own several events with the same
-- address. Lowercase, and only on accounts that belong to an event.
ALTER TABLE "users" ADD COLUMN "contact_email" TEXT;

ALTER TABLE "users"
  ADD CONSTRAINT "users_contact_email_shape" CHECK (
    "contact_email" IS NULL
    OR ("contact_email" = lower("contact_email") AND char_length("contact_email") BETWEEN 3 AND 254 AND position('@' in "contact_email") > 1)
  ),
  ADD CONSTRAINT "users_contact_email_staff_only" CHECK ("contact_email" IS NULL OR "owner_event_id" IS NOT NULL);
