-- Stage 5b: what an owner can change on their card (front lines and a colour
-- from the design's palette, config/designs), and asking the platform Admin to
-- publish a draft. All empty for every existing event, which prints as before.
ALTER TABLE "events"
  ADD COLUMN "card_line_1" TEXT,
  ADD COLUMN "card_line_2" TEXT,
  ADD COLUMN "card_colour_key" TEXT,
  ADD COLUMN "publish_requested_at" TIMESTAMPTZ(3),
  ADD COLUMN "publish_note" TEXT;

ALTER TABLE "events"
  ADD CONSTRAINT "events_card_line_1_length" CHECK ("card_line_1" IS NULL OR char_length("card_line_1") BETWEEN 1 AND 60),
  ADD CONSTRAINT "events_card_line_2_length" CHECK ("card_line_2" IS NULL OR char_length("card_line_2") BETWEEN 1 AND 60),
  ADD CONSTRAINT "events_card_colour_key_format" CHECK ("card_colour_key" IS NULL OR ("card_colour_key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("card_colour_key") <= 40)),
  ADD CONSTRAINT "events_publish_note_length" CHECK ("publish_note" IS NULL OR char_length("publish_note") BETWEEN 1 AND 500),
  -- Only a draft can be waiting to be published.
  ADD CONSTRAINT "events_publish_request_draft_only" CHECK ("publish_requested_at" IS NULL OR "status" = 'DRAFT');
