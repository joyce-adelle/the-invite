-- Event addresses that would clash with real paths (/admin/login, /admin/hosts, /e, ...)
-- can't be used (lib/validation/event.ts keeps the same list).
ALTER TABLE "events" ADD CONSTRAINT "events_slug_not_reserved" CHECK ("slug" NOT IN ('login', 'hosts', 'accounts', 'support', 'guests', 'new', 'api', 'admin', 'e', 'check-in', 'invite', 'event', 'printed', 'progress'));
