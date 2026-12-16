-- Stage 7b: invitations to sign up, replacing the beta's hard-coded list. The
-- link's token is random; only its SHA-256 is stored. Using an invite verifies
-- the email it was sent to, which becomes the owner's contact email.
ALTER TABLE "users" ADD COLUMN "contact_email_verified" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "organiser_invites" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "sent_by_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "event_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "organiser_invites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "organiser_invites_token_hash_key" ON "organiser_invites"("token_hash");
CREATE UNIQUE INDEX "organiser_invites_event_id_key" ON "organiser_invites"("event_id");
CREATE INDEX "organiser_invites_created_at_idx" ON "organiser_invites"("created_at");

ALTER TABLE "organiser_invites" ADD CONSTRAINT "organiser_invites_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "organiser_invites" ADD CONSTRAINT "organiser_invites_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "organiser_invites"
  ADD CONSTRAINT "organiser_invites_email_shape" CHECK ("email" = lower("email") AND char_length("email") BETWEEN 3 AND 254 AND position('@' in "email") > 1),
  ADD CONSTRAINT "organiser_invites_token_hash_shape" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "organiser_invites_expiry_after_sending" CHECK ("expires_at" > "sent_at"),
  -- Used or cancelled, never both; an event only on a used invite.
  ADD CONSTRAINT "organiser_invites_used_or_cancelled" CHECK ("used_at" IS NULL OR "cancelled_at" IS NULL),
  ADD CONSTRAINT "organiser_invites_event_when_used" CHECK ("event_id" IS NULL OR "used_at" IS NOT NULL);

-- A verified contact email only on an account that has one.
ALTER TABLE "users" ADD CONSTRAINT "users_contact_email_verified_has_email" CHECK (NOT "contact_email_verified" OR "contact_email" IS NOT NULL);
