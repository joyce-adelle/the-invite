# Working on TheInvite

TheInvite is a multi-event invitation app: Next.js 16, Prisma 7, Better Auth, PostgreSQL. Read [README.md](README.md) first (its "Who's who" table is the vocabulary) and [AGENTS.md](AGENTS.md) (Next.js 16 differs from what you may remember: read `node_modules/next/dist/docs/` before writing Next code). Plans for each stage are in [docs/plans/](docs/plans/).

## Always test in the browser

A change isn't done until you have used it in a real browser and seen that it works **and looks as expected**.

- Start the app (or use the dev server if one is already running on port 3000: don't stop one you didn't start), drive the real pages as each kind of person the change touches (guest, check-in, manager, owner, platform Admin, signed out), and look at screenshots, not only at text.
- Check that the browser console and the server log have no errors.
- Check the pages a change could break nearby, and a narrow (phone) width for guest and door pages.
- Clean up: delete test events and accounts you made, and stop only the servers you started.
- Say plainly what you tried and what you could not try.

## Words we use

- **Admin**: the platform's own people (`users.role = super_admin`). They see every event.
- **Owner**, **Manager**, **Check-in**: a person's role in one event.
- **Host**: a group of guests with tables and its own link. Never a person.

## How we work

- One feature branch per piece of work, with **micro-commits that group related changes**. Squash-merge to `main` as one commit titled `Feature/<branch name with spaces>`, and only when asked. Don't push unless asked.
- Before merging, have the `pr-reviewer` agent review the branch, and fix what it finds that matters.
- Write a short plan in `docs/plans/` before a big stage, and add an "As built" note when it's done. Keep the README in step with the code.
- Commit messages say what changed and why, in plain words.

## Checks before you say it's done

- `npx tsc --noEmit` after every edit (the test runner doesn't type-check).
- `npm test`, `npm run lint` (no new warnings), and `npm run build` when routes, config or Next settings changed.
- Schema changes: write a migration, apply it locally, and confirm there is no drift (`prisma migrate diff`). Never edit a migration that has been deployed.
- Add tests with every change. Prefer tests that run the behaviour; a test that only reads source text is a guard of last resort.
- **Who-may-do-what is tested for real.** `tests/as-person.ts` runs the app's own route handlers and server actions as a signed-in person, so a new owner-only or manager-only endpoint gets a case in `tests/role-access.test.ts` for each of owner, manager, check-in, a stranger from another event, signed out and the platform Admin.

## Code rules

- **Every record belongs to one event.** Every query filters by the event's id; another event's record behaves exactly like one that doesn't exist.
- **Check access first.** Pages use `requireEventRole`; server actions take the event's address first and call `requireEventWrite` before reading any input; route handlers check the session themselves. Take the event from the verified access, never from what the browser sent.
- An ended (archived) event is read-only for everyone; a draft is writable only by an Admin.
- Build addresses with `lib/routes.ts`, never by hand. `/admin` is reserved for the future platform Admin area.
- Check input with zod in `lib/validation/`. Text that is printed or shown is tidied (control and direction characters removed).
- An event's own details live on the event in the database, not in code. Card designs are files in `config/designs/` and `template/designs/`.
- Private things stay private: never print or commit secrets or the Admin password, never send real email from a test (`tests/no-email.ts`), and keep guest details out of logs.
- Database tests run only against a local database and clean up after themselves.
