-- A verified contact email stays verified only while it is the same address: any
-- change of address (whatever makes it) clears the flag, so a reset code (stage
-- 7c) is never sent to an address nobody proved is theirs.
CREATE FUNCTION "users_contact_email_unverify"() RETURNS trigger AS $$
BEGIN
  IF NEW."contact_email" IS DISTINCT FROM OLD."contact_email" AND NEW."contact_email_verified" = OLD."contact_email_verified" THEN
    NEW."contact_email_verified" := false;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_contact_email_unverify"
BEFORE UPDATE OF "contact_email" ON "users"
FOR EACH ROW
EXECUTE FUNCTION "users_contact_email_unverify"();
