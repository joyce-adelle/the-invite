-- What an event's access card says about the event itself, now on the event
-- instead of written into the code. Both are optional: empty leaves that block
-- off the card.
ALTER TABLE "events" ADD COLUMN "venue" TEXT;
ALTER TABLE "events" ADD COLUMN "colour_of_the_day" TEXT;

ALTER TABLE "events"
  ADD CONSTRAINT "events_venue_length" CHECK ("venue" IS NULL OR char_length("venue") BETWEEN 1 AND 120),
  ADD CONSTRAINT "events_colour_of_the_day_length" CHECK ("colour_of_the_day" IS NULL OR char_length("colour_of_the_day") BETWEEN 1 AND 60);

-- Event #1's cards printed this text, so it keeps it.
UPDATE "events"
SET "venue" = 'AB FOUNDATION CIVIC CENTER, ADO-EKITI',
    "colour_of_the_day" = 'WHITE AND OFI'
WHERE "slug" = 'iya-opeke-80';
