-- Stage 7c: an event's owner who forgot their password gets a 6-digit code at
-- their verified contact email. Only an HMAC of the code is stored; it works for
-- 10 minutes and 5 tries, and only the newest of an account's codes works.
CREATE TABLE "owner_reset_codes" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "owner_reset_codes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "owner_reset_codes_user_id_created_at_idx" ON "owner_reset_codes"("user_id", "created_at");

ALTER TABLE "owner_reset_codes" ADD CONSTRAINT "owner_reset_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "owner_reset_codes"
  ADD CONSTRAINT "owner_reset_codes_hash_shape" CHECK ("code_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "owner_reset_codes_attempts" CHECK ("attempts" BETWEEN 0 AND 5),
  ADD CONSTRAINT "owner_reset_codes_expiry" CHECK ("expires_at" > "created_at");
