-- Which card design an event prints on (config/designs.ts). Every event so far,
-- event #1 included, uses the one design that existed: "classic-floral". The
-- database can't know the library, so it only checks the key's shape; the app
-- checks it against the library and falls back to the default for an unknown key.
ALTER TABLE "events" ADD COLUMN "design_key" TEXT NOT NULL DEFAULT 'classic-floral';

ALTER TABLE "events"
  ADD CONSTRAINT "events_design_key_format" CHECK ("design_key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("design_key") <= 40);
