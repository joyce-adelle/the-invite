# TheInvite

A lightweight event invitation app. Guests request an invitation from the host who invited them; managers approve requests, which assigns a table and emails the guest a personalised two-page PDF access card.

- **Next.js 16** (App Router, Cache Components) · **React 19** · **Tailwind CSS v4**
- **PostgreSQL** via **Prisma 7**. Local Postgres runs in Docker; production is any hosted Postgres set through `DATABASE_URL`.
- **Better Auth** sign-in: username and password, with users, sessions and password hashes in Postgres (the `username` and `admin` plugins and the Prisma adapter). Roles ([lib/roles.ts](lib/roles.ts)) are of two kinds: a **platform** role (`users.role`: `super_admin`, made by the seed from `ADMIN_USERNAME` / `ADMIN_PASSWORD`, or `user`) and an **event** role per event (`event_members`: owner, manager or check-in). An event's staff sign in as `<event>:<name>`. There is no sign-up
- **Resend** for access-card emails
- **pdf-lib** overlays guest details onto the card template

## Setup

Requires Node 20.19+ and Docker.

```bash
npm install                   # also generates the Prisma client
cp .env.example .env.local    # then fill in the values
docker compose up -d          # local Postgres on localhost:5433
npm run db:migrate            # apply migrations (prisma migrate dev)
npm run db:seed               # create two demo events with hosts and tables, and the super admin from ADMIN_USERNAME / ADMIN_PASSWORD
npm run dev
```

All environment variables are server-only. See [.env.example](.env.example) for what each one is.

### Database

- `DATABASE_URL` is the only database setting. The Prisma CLI reads it from `.env.local` just like Next.js does ([prisma.config.ts](prisma.config.ts)).
- Local data persists in the `pgdata` Docker volume across restarts. `docker compose down -v` deletes it.
- **Schema changes:** edit [prisma/schema.prisma](prisma/schema.prisma), then run `npm run db:migrate -- --name <change>` and commit the new folder in `prisma/migrations/`.
- **The platform super admin** is a row in the `users` table with a plain username and `role = super_admin`, made only by the seed ([lib/admin-account.ts](lib/admin-account.ts)): `npm run db:seed:admin` makes the `ADMIN_USERNAME` account one (promoting an existing ordinary platform account, re-enabling a disabled one, or setting a new password), without touching events. There can be more than one. It acts as an owner in every event and is the only account that may use Better Auth's own admin API; it belongs to no event, and nobody can change it from the app. An event's staff are never platform super admins (a database constraint). **After deploying the migrations that add event roles, run `npm run db:seed:admin` once**: the old super admin becomes an owner of event #1 only, so until then nobody has platform access.
- **Events.** Every host, table, guest, help request and door count belongs to one event (`events`), and the foreign keys between them include `event_id`, so the database refuses links across events. Table numbers and guest names are unique within an event. The plan is [docs/plans/stage-2-multi-event.md](docs/plans/stage-2-multi-event.md).
- **Development data** comes from [prisma/seed.ts](prisma/seed.ts): two published demo events that share host names, table numbers and a guest's name, so local work always exercises keeping events apart. Re-run `npm run db:seed` after editing it: it updates in place and never deletes, because guests reference hosts and tables. Don't change a host's `slug` once guests exist.
- **Production:** back the database up, then run `npm run db:deploy` (`prisma migrate deploy`) against it. The `events` and `event_roles` migrations turn the data already there into event #1 (`iya-opeke-80`, archived) and its staff. Rehearse them on a restored copy first, and check that no account needs to sign in by email: an account with no username can't sign in, so the migration leaves it with no event and no powers. Then run `npm run db:seed:admin` with `ADMIN_USERNAME` and `ADMIN_PASSWORD` set (it prints nothing and does nothing if they aren't) and look for "Created platform super admin". **Tell event #1's staff** they now sign in with the **Event** field set to `iya-opeke-80` (`/login?event=iya-opeke-80`). If your provider gives you a pooled connection string (e.g. Supabase's transaction pooler), run migrations with its direct or session connection string.
- Some constraints live only in the migration SQL because Prisma's schema language can't express them: normalised emails, approved guests must have a table, and capacities must be positive.

### Resend

Access cards are emailed with [Resend](https://resend.com), as a PDF attachment. Verify your sending domain at <https://resend.com/domains>, then set:

- `RESEND_API_KEY`: your API key.
- `EMAIL_FROM`: the sender, e.g. `"TheInvite <invites@your-domain.com>"`, on the verified domain.

Without these settings nothing is sent: a card email fails, the card is marked **failed** and a manager can resend it once email is configured.

A card email goes out when a guest is approved, when their table changes, and when a manager resends it. It is **one email with the same wording every time**: a warm note to the guest by name, the event, who invited them, their table, a reminder to keep the attached access card for the event, and the two-page PDF card. The card is generated at the moment of sending from the guest's current details, so after a table change both the automatic email and a resend carry the new table. Nothing is ever sent for pending, rejected or cancelled guests. **Guests a manager adds ("Add a guest") are not emailed automatically:** `Guest.createdByManager` marks them, and approving or moving them sends nothing and leaves their card status alone. The manager can download the card, or email it on purpose with **Send access card** (a resend always sends).

If the email can't be sent, the guest stays approved and their card is marked **failed** (the last successful send time is kept, never overwritten). The manager sees the reason in a message, and **Resend access card** tries again. Only a signed-in manager can resend.

Transient problems (rate limiting, Resend outages, network errors) are retried up to three times with the same idempotency key, so a retry can't deliver the email twice. Other errors, such as an unverified domain or an invalid address, fail straight away. The code is in [lib/email.ts](lib/email.ts) and `sendAccessCard` in [lib/access-card.ts](lib/access-card.ts).

## Where things live

| Path | Purpose |
| --- | --- |
| [config/designs.ts](config/designs.ts) and [config/designs/](config/designs/) | The library of access-card designs: the list an event chooses from, and each design's layout, font and colour. An event's own details (name, time zone, venue, colour of the day, email switch, design) are on the event, in the database |
| [lib/routes.ts](lib/routes.ts) | Every address in the app, built from an event's address (its `slug`) |
| [prisma/schema.prisma](prisma/schema.prisma) | Database schema (hosts, tables, guests); migrations in [prisma/migrations/](prisma/migrations/) |
| [prisma/seed.ts](prisma/seed.ts) | Development data: two demo events with hosts and tables |
| [lib/data/events.ts](lib/data/events.ts) | Reading and creating events |
| [lib/roles.ts](lib/roles.ts), [lib/event-access.ts](lib/event-access.ts) | The platform and event roles, and a person's role in an event (`roleIn`, `accessFor`) |
| [lib/data/hosts.ts](lib/data/hosts.ts) | Server-only host reads (`getHosts`, `getHost`) with their tables |
| [lib/data/guests.ts](lib/data/guests.ts) | Server-only guest data access: requests, approve/reject/cancel, tables, card status, dashboard counts |
| [lib/data/errors.ts](lib/data/errors.ts) | `GuestError` with a `code` for expected failures (host full, table full, …) |
| [lib/prisma.ts](lib/prisma.ts) | Prisma client |
| [lib/guest.ts](lib/guest.ts) | `Guest` type, status enums and `normalizeEmail` (safe in client components) |
| [lib/invitations.ts](lib/invitations.ts) | Approval, table-move and resend flows: a seating decision followed by sending the card |
| [lib/seating.ts](lib/seating.ts) | Capacity and table-occupancy calculations |
| [lib/data/support.ts](lib/data/support.ts) | Server-only data access for help requests: create, list, counts, resolve |
| [lib/actions/support.ts](lib/actions/support.ts) | The public "Need help?" server action (validates, saves, never reveals guest info) |
| [lib/validation/support.ts](lib/validation/support.ts) | Zod rules and length limits for the help form, shared by the form and the server |
| [components/app/invitation/support-form.tsx](components/app/invitation/support-form.tsx) | The help form shown on the invitation pages |
| [app/manage/[slug]/support/](app/manage/[slug]/support/page.tsx) | Manager "Help requests" page; the header bell ([support-notifications.tsx](components/app/manage/support-notifications.tsx)) shows the latest open ones |
| [tests/](tests/) | `npm test`: validation, server action and data-layer tests |
| [app/globals.css](app/globals.css) | Theme tokens (brand palette, radius, shadows, fonts) used by every component |
| [components/ui/](components/ui/) | shadcn/ui components (Radix base); add more with `npx shadcn@latest add <name>` |
| [components/layout/](components/layout/) | `Container`, `PublicShell`, `ManageShell`, `PageHeader` |
| [template/designs/](template/designs/) | One two-page template PDF per design (page 1 unchanged, page 2 gets the overlay) |
| [template/fonts/](template/fonts/) | The card font (Noto Sans Bold, Latin subset) and its licence; see its README |
| [lib/access-card.ts](lib/access-card.ts) | Server-only card generation (`createAccessCardPdf`) and the card email (`sendAccessCard`) |
| [lib/email.ts](lib/email.ts) | Server-only Resend wrapper: reads the key and sender from the environment, retries transient failures |

## Events

### Who's who

The words are used the same way in the app, the code and these docs:

| Word | Who | Where they work |
|---|---|---|
| **Admin** | The platform's own people: you, and anyone you make one. Sees every event and can do anything in any of them. Stored as `users.role = super_admin`. | `/admin` (reserved for the platform's own area, built later). Until then they use `/manage` like anyone else |
| **Owner** | The person the event belongs to: whoever signed up and so created it (or was made owner by the Admin). Everything a manager can do, plus hosts, tables and the event's managers. | `/manage/<address>` |
| **Manager** | Runs one event day to day: guests, cards, help requests, check-in users. Made by an owner. | `/manage/<address>` |
| **Check-in** | Door staff: look up a scanned guest and confirm entry, nothing else. | `/check-in/event/<address>` |
| **Host** | Not a person with an account: a group of guests (a family, a friend group) with its own tables and link. | `/e/<address>/invite/<host>` |

Owner, manager and check-in are *event* roles, kept per event (`event_members`): a role in one event gives nothing in another. Admin is a *platform* role that counts as an owner in every event; being an owner or manager of an event gives nothing across the platform.

Everything an event has lives under its **address** (`slug`, like `iya-opeke-80`): lowercase letters, digits and hyphens, never changed once made (its staff sign in with it). Addresses the app's own pages use (`login`, `hosts`, `e`…) can't be taken, in code ([lib/validation/event.ts](lib/validation/event.ts)) or by the database.

| Who | Address |
| --- | --- |
| Guests | `/e/<address>` (the hosts), `/e/<address>/invite/<host>` (+ `/received`, `/help`) |
| Managers and owners | `/manage/<address>` (dashboard), `/hosts`, `/hosts/<id>`, `/accounts`, `/support`, `/guests/<id>/access-card` under it |
| Door staff | `/check-in/event/<address>` (+ `/printed`, `/progress`), and a guest's QR code at `/check-in/<code>` (the code says which event) |
| Sign in | `/login?event=<address>`; `/manage` and `/check-in` on their own list a person's events (straight in when there is one) |

[lib/routes.ts](lib/routes.ts) builds every one of these, so nothing writes an address by hand. **The event comes from the address, who you are from your session, and what you may do from the database**: every page and action checks your role *in that event* first (`requireEventRole` / `requireEventWrite` in [lib/manager-session.ts](lib/manager-session.ts)), and a stranger to an event gets "not found", exactly as for an event that doesn't exist.

**Status** (`Event.status`): a **draft** is private (not found to the public; only the platform super admin can change it), a **published** event is live, and an **archived** (ended) event is read-only for everyone, owners and the platform super admin included, and its guest pages say it has ended and take no form. Every change, public request and door check-in refuses a non-live event; reads (the dashboard, card downloads, progress) still work.

**Email** (`Event.emailEnabled`): off by default. When off, nothing is ever emailed, automatically or on purpose: managers download each card from the guest list and share it however they like, the "Send access card" action and the card-status badge are hidden, a manual send is refused with the reason, and guest-facing pages say the host will share the card instead of promising an email.

**Event settings** (`/manage/<address>/settings`, owners only): name, time zone, venue and colour of the day, saved by [lib/actions/event-settings.ts](lib/actions/event-settings.ts), which checks for an owner of the event, and that the event can be changed, before it reads anything sent. Only those four details can be saved ([lib/validation/event.ts](lib/validation/event.ts)); the address, status, email switch and tables aren't an owner's to change here. The page also shows those facts read-only and has **Download a sample card**, a card for "Sample Guest" with the event's real text, so a long venue can be checked before guests get theirs. Like every change, it needs a live event: an ended event is read-only, and a draft only the platform Admin can change.

**Downloading every card** (`/manage/<address>/cards`, managers and owners, ended events too): one ZIP with a PDF per approved guest, named `Table 03 - Tunde Bakare.pdf` so a folder sorts by table (two guests with one name become `… (2).pdf`). `?host=<id>` limits it to one host; the dashboard's **Download all cards** button follows the host filter. It is streamed ([lib/zip.ts](lib/zip.ts), [lib/card-archive.ts](lib/card-archive.ts)): each card is made, written and let go, so a big event never holds hundreds of PDFs in memory. A card that can't be made is left out and listed in `CARDS-THAT-FAILED.txt` inside the ZIP. For a very large event, check your host's time limit for one request.

Making and opening events (until organisers can make their own):

```bash
npm run event:create -- --name "Ada's 40th" --slug adas-40th --time-zone Europe/London --tables 20 --seats 10 --email --owner ada
npm run event:status -- adas-40th published      # or draft / archived
```

`event:create` makes a draft with its tables, and with `--owner` its first owner (password from `OWNER_PASSWORD`, or a random one shown once). Event #1's old addresses (`/invite/…`, `/admin/hosts`, `/check-in/printed`…) redirect to `iya-opeke-80` for now, and old `/admin/<address>/…` links and `/admin/login` redirect to `/manage/…` and `/login` ([next.config.ts](next.config.ts)).

### Signing up and signing in

Every account belongs to one event. **Signing up is creating an event**, from an invite (`/signup?invite=…`): the event's name, a username and a password make a draft event and its owner, and sign them in. The event's address comes from its name (`slugFromName` in [lib/validation/event.ts](lib/validation/event.ts): "Ada & Tunde's Wedding" → `ada-tundes-wedding`, then `-2`… if taken); nobody types it. The invite's email becomes the owner's verified contact address (`users.contact_email`, `contact_email_verified`), not how they sign in, so the same person can own several events. **Invites** are sent by the platform Admin from `/admin/invites` (lib/invites.ts): an email with a link that works once, for 14 days; only the link's SHA-256 is stored, and the Admin can send it again (a new link) or cancel it. One invite makes one event.

Each event has its **own sign-in page, `/e/<address>/login`**, where staff give only their username and password. Owners are shown it (with a Copy button) after signing up, and on the Accounts page to send to staff. `/login` still works for Admins and anyone without the link. A forgotten owner password: **Forgot your password?** on the event's sign-in page emails a 6-digit code to the owner's verified contact email (10 minutes, 5 tries); managers and door staff ask their owner, who resets them on the Accounts page; the Admin can also reset an owner from the console.

**Setting up and publishing.** After signing up the owner goes through `/manage/<address>/setup`: details, design, their card (a design such as Plain lets them write the front's lines and choose a colour from its palette; the card's text, frame and email follow), tables, and **Ask to publish**. During the beta the platform Admin looks at each request on `/admin` and publishes it or declines it with a note the owner sees. A draft can be changed by its own staff; the door (check-in) opens only once it is live.

**The Admin console** (`/admin`, platform Admins only): Overview (requests to publish, live events changed in the last 7 days), Events (every event, searchable; on each: publish, end or reopen, email to guests on or off, and its owners' password reset and disable), Invites (send, send again, cancel, and delete ones that ran out or were cancelled), Admins (add, reset, disable; never yourself or the last active one), Old drafts (delete drafts nobody has changed or signed in to for 30 days, with no guests). See [docs/plans/stage-7-admin-console.md](docs/plans/stage-7-admin-console.md).

## Help requests

Guests who can't register, or haven't received their card, can send a message from the invitation pages (below the form, and on the "already registered" and "no places left" screens). It needs no registration and is never linked to a guest record, so nothing about the form's response reveals whether a name or email is registered.

Requests are saved in PostgreSQL (`invitation_support_requests`). There is no email: managers see them in the app, via the bell in the manage header (open count plus the latest few) and the **Help requests** page, where they can be filtered open/resolved and marked resolved. The header count refreshes when the page does or when a request is resolved, not live.

## Access cards

Cards are generated on demand from the template of the event's **design** (`designKey` on the event; [template/designs/](template/designs/)), for every host and table of that event. Each card is built in memory with `pdf-lib`: page 1 is kept exactly as it is, and the host's name, the guest's name and `TABLE n` are drawn onto page 2. The source files are never modified, and nothing generated is stored. The same function ([lib/access-card.ts](lib/access-card.ts)) serves the manager **download** button and the email sent on approval, on a table change and on resend, so they always match.

- **Designs:** each design is a config object in [config/designs/](config/designs/) plus a template PDF, listed in [config/designs.ts](config/designs.ts). Owners choose one under **Settings → Card design** (and see a sample of each). An unknown key falls back to the default, `classic-floral` (event #1's card). **To add a design:** make its two-page template (the "Plain" one is drawn by `node scripts/make-plain-template.mjs`), add `config/designs/<key>.ts` with its positions, font and colour, register it in `config/designs.ts`, run `npm run designs:previews` (macOS) for the chooser's picture, and the test suite checks it like every other design. The design also sets the **colours of the card email** (`email` in its file), so the email matches the card. Changing an event's design only affects cards made afterwards.
- **Layout and wording** live in each design's file, such as [config/designs/classic-floral.ts](config/designs/classic-floral.ts).
- **Two names:** the **guest's own** name comes first, at the top, with a "Guest Name" label. The template has no place for it, so the generator adds it, and every other field sits one slot lower. The "Guest Type" slot shows the **host's** name (read from the database, so a renamed host is picked up on the next card). Every label keeps its distance to its answer from the example card, and the gap between one answer and the next label is the same all the way down (a little tighter than the example, to fit the extra field). The positions are in the design's file in [config/designs/](config/designs/).
- **Fixed labels:** the blank template's page 2 is only the artwork, so the labels from the example ("Guest Type", "Table No.", "THIS CARD ADMITS ONE") are drawn by the generator from `staticText`. Set it to `[]` if they are added to the template artwork instead.
- **The event's own text:** the **Location** and **Colour of the day** blocks come from the event's `venue` and `colourOfTheDay` (each design's `venue` and `colourOfTheDay` hold where they go). Each is printed in capitals under its label, kept clear of the QR code: at full size if it fits (the venue may take two lines), then a little smaller, and only then cut short with "…". An event with no text for a block leaves it off, label and all. Event #1 keeps the text its cards always had.
- **Font:** Noto Sans Bold stands in for the design's Canva Sans Bold (not openly licensed). It covers Yorùbá letters and tone marks. See [template/fonts/README.md](template/fonts/README.md) to change it.
- **Names (both fields):** shown in capitals. A long name shrinks to fit, then goes onto two lines, and only if it still doesn't fit is the end shortened with "…". Characters the font lacks print as "?".
- **Deployment:** the template and font are read from disk, so `next.config.ts` lists them in `outputFileTracingIncludes`. Keep that list in step if you move them.

## Staff accounts

Accounts are managed at **Staff accounts** in the manage header ([app/manage/[slug]/accounts](app/manage/[slug]/accounts/page.tsx)), for the event the manager is signed in to. **Add manager** (owners only) creates a manager with a username and password. Any manager can add check-in users. An owner (or the platform Admin) can disable, re-enable or reset any manager or check-in user of the event; a manager only check-in users; nobody can change an owner or their own account here ([lib/staff-accounts.ts](lib/staff-accounts.ts)). The server enforces all of it, whatever the page shows. A disabled manager is signed out everywhere and has no rights until re-enabled. The page shows the event's sign-in link (`/login?event=<address>`). The rest of this section is about check-in accounts.

### Check-in accounts

Door staff get their own accounts, with the check-in role, so they can check guests in without any manager rights. Managers manage them under **Check-in users** on the same page: create one with a username and password, see which are active, disable or re-enable one, and reset a password.

- **Same accounts, same sign-in, one event each.** They are ordinary Better Auth users (the `users` and `accounts` tables) that belong to one event (`users.owner_event_id`) and hold a role in it (`event_members`: owner, manager or check-in). A staff account is stored as `<event address>:<name>` (`iya-opeke-80:door1`), so two events can each have a `door1`; people see just `door1`, and sign in on the login page with an **Event** field (filled in from the event's sign-in link, and remembered on the device). The placeholder email Better Auth requires carries the address too. Usernames are unique within an event and not case sensitive; passwords need at least 8 characters and are hashed by Better Auth. A database trigger keeps a staff account out of every other event.
- **Managed by the app, not through Better Auth's API.** Better Auth's admin API knows nothing about events, so it is for the platform super admin alone ([lib/auth.ts](lib/auth.ts)). The manage pages' server actions ([lib/actions/staff-accounts.ts](lib/actions/staff-accounts.ts)) check for a manager of the event first; [lib/staff-accounts.ts](lib/staff-accounts.ts) then works out the caller's role in that event again from their own session, and only touches accounts made in that event, so an account of another event is "not found". None of Better Auth's admin endpoints are reachable over HTTP ([app/api/auth](app/api/auth/[...all]/route.ts) only allows sign-in and sign-out).
- **Disabling** sets the account's `banned` flag: it can't sign in (it's told it has been disabled), and every session it has is deleted at once, so a phone left signed in can't check anyone else in. A disabled account has no role in any event (`roleIn` in [lib/event-access.ts](lib/event-access.ts)), should a session ever survive. Check-ins it already made are kept. **Resetting a password** also signs the account out everywhere.
- **What a check-in account sees.** After sign-in it lands on its event's door page (`/check-in/event/<address>`), which only says how to scan a QR code, with its username and Sign out. A scanned QR link shows the guest's name, table, host, invitation status and check-in status, never their email, and a Confirm button. Every manager page, action and download sends it back to the door or refuses it (`requireEventRole` in [lib/manager-session.ts](lib/manager-session.ts) checks the role in that event, not just the session).
- **Rate limit:** Better Auth's default for production allows 3 sign-in attempts per 10 seconds from an address.

## Check-in

Every approved guest's card carries a QR code in the bottom-right corner of page 2, and the same code is shown inside the approval email (and attached PDF alongside it). It opens `<BETTER_AUTH_URL>/check-in/<token>` in the phone's own browser.

- **The token** (`Guest.checkInToken`) is 18 random bytes from the server's secure generator (24 URL-safe characters), unique in the database and unrelated to the guest's name, email or id. It is made when the guest is approved and then kept for good: resending a card, moving a table or approving someone again never changes it. A guest who was approved before QR codes existed has none until their card is next sent, when one is made once. The token is never part of the guest lists sent to the browser, and isn't logged.
- **Same code everywhere:** the PDF and the email build their QR picture from one address (`checkInUrl` in [lib/check-in/check-in.ts](lib/check-in/check-in.ts)), and the card is regenerated from current details every time, so a new table shows while the code stays the same. Where the code sits on the card is `qr` in the design's file in [config/designs/](config/designs/).
- **The page** ([app/check-in/[token]](app/check-in/[token]/page.tsx)) is for people who work at the guest's event (any role there). The code carries no event, so the page finds the event from the code, then checks the person's role in it. Anyone else (a stranger, staff of another event, a code that is nobody's) sees the same generic "restricted" page that reveals nothing, whether or not the code is real, with a link to sign in that brings them back afterwards. A manager sees the guest's name, table, invitation status and check-in status, and presses **Confirm check-in**; opening the page never checks anyone in.
- **Check-in is decided by the server, once.** `checkInGuest` ([lib/data/check-in.ts](lib/data/check-in.ts)) is a single conditional update that only matches an approved guest whose check-in fields are both still empty, and fills both in the same statement, so two managers confirming at once can't both succeed: the second is told the guest already checked in, with the first manager's details, which are never overwritten. The database also refuses a check-in with only one of the two fields. Pending, rejected and cancelled invitations are refused, with the reason; a cancelled guest's old QR code no longer works.
- **Who checked in:** `checkedInBy` is a foreign key to the user id from the verified session, manager or check-in account alike, shown by username. An account that has checked guests in can't be deleted (disable it instead), so the record never dangles.
- **Dashboard:** attendance cards (approved, checked in, not yet, percentage) are counted from the database on each load, and the Approved tab has a check-in filter and column.

## Tests

`npm test` runs Node's built-in test runner. The database tests write to `DATABASE_URL`, so they skip themselves unless it points at a local database, and they delete what they create. Tests never send real email: they pass in a stand-in mail client, and [tests/no-email.ts](tests/no-email.ts) blanks the API key so a test that forgets would fail rather than send. Test files run one after another, since they share the local database. [tests/card-delivery.test.ts](tests/card-delivery.test.ts) runs the whole story (first send, failed send, resend, resend after a table change) through the real flows and the real card generator, reading the attached PDFs back. QR codes are read back with a decoder (`jsqr`) from the card's picture and from the email's, to prove they hold the same address.

## Hosts and tables

Owners (and the platform Admin) manage hosts at **Hosts** in the manage header (managers don't see it, and are sent back to the dashboard) (`/manage/<address>/hosts`, [lib/data/host-management.ts](lib/data/host-management.ts)):

- **Table settings:** how many tables the event has (numbered from 1) and seats per table, stored on the event (`Event.maxTables`, `Event.seatsPerTable`). More tables appear unassigned and digital. Fewer is refused while a table above the new number belongs to a host or has ever had a guest; fewer seats is refused while a table has more approved guests than that.
- **Hosts:** add one (its web address, `/invite/<slug>`, is made from the name and never changes; its id is random and never shown), rename it (cards made afterwards show the new name), hide it from the public page (its link stops taking requests; its guests, cards, tables and check-ins are kept, and managers can still add guests), or delete it (only with no guests at all and no tables).
- **Tables:** give a free table to a host, move a table between hosts, give one up (unassigned), and switch it between physical and digital. A host's guest count is always its tables' seats added up, recalculated with every change. A table where approved guests are seated never moves or becomes physical: move the guests to another table first (Change table on the dashboard).
- **Each host's page** shows its guests (capacity, physical seats, digital places left, approved, pending, checked in, rejected and cancelled), its tables with who's seated, and a link to its guests on the dashboard.
- Every change takes the same per-host seating lock as approvals, so an approval and a table moving away can't both happen.

## Physical and digital cards

Every table is either **physical** (the host hands out printed cards, which have no QR code) or **digital** (guests request online and are emailed a card with a QR code). It's `Table.cardType`.

- **Physical seats are taken.** A physical table counts as full: approval and table changes only ever seat guests at digital tables, and a host's places for approvals are its guest count minus its physical seats ([lib/utils.ts](lib/utils.ts) `hostOccupancy`).
- **Requests stay open.** The public page still lists every host, and requests are measured against everyone the host may bring, physical cards included, so a host whose tables are all physical still takes requests. The manager decides at approval: the error says there's no digital seat and what to do, which is to move the guest to another host (Edit details), or make one of the host's tables digital.
- **Switching a table.** On a host's page (Hosts, or Manage on a dashboard host card), a manager can make any table physical or digital. A table can't be made physical while approved guests are seated there; move them first.
- **Checking in** guests with physical cards is a count per table (below); the QR check-in is for digital cards.

## At the door

Staff (check-in accounts and managers) have three tabs on the check-in pages:

- **Scan QR:** the phone's camera opens a guest's QR link, as before.
- **Printed cards** (`/check-in/event/<address>/printed`): printed cards have no names or QR codes in the app, so staff choose the **Guest Type** on the card and type its **Table No.** The app checks that the table belongs to that host and uses printed cards. If not, it says whose table it is, or that it's a QR table, and records nothing. Staff then record how many arrived (− / + then Record). A table's count never goes past its seats, even with several phones recording at once, and every entry records who made it and when. A mistaken entry can be undone; the undo is kept with who did it ([lib/data/physical-check-in.ts](lib/data/physical-check-in.ts), table `physical_arrivals`).
- **Progress** (`/check-in/event/<address>/progress`): arrived against expected, in total, for QR cards (approved guests checked in) and printed cards (counted against the seats), per host and per table. Check-in accounts see counts only; managers also see the latest arrivals with names. It updates when you press **Refresh**, never by itself. The dashboard links to it.

A printed-card table with arrivals counted can't be moved to another host or made digital, and seats per table can't go below a table's count.

## Business rules

- One access card admits one person; couples need two cards.
- An email address can be used for more than one request (e.g. a couple sharing an address). Each request is still one card for one person.
- Only approved guests count towards capacity. Pending, rejected and cancelled guests never use a place or a seat.
- A pending, rejected or cancelled guest can be approved. Approval re-reads the guest, checks the host still has a place, and seats them at the host's first table with a free seat, all under a per-host lock so simultaneous approvals can't overfill a table or approve one guest twice. If there is no room the error says what to do (cancel another invitation to free a place or seat), and the manager can then approve again. Only pending requests can be rejected.
- The access card is marked **sent** only after the email succeeds; until then it is "not sent", and a failed send is "failed" so it can be resent. The email is sent with Resend (`sendAccessCard` in [lib/access-card.ts](lib/access-card.ts)); with email not configured it fails instead of pretending to send.
- Managers can move an approved guest to another of their host's tables, never past its capacity. A move automatically sends the guest a new card.
- Cancelling an approved invitation keeps the record (table, approval and card details, plus a cancellation time) and frees the seat and the host's place at once. Nothing is deleted, and the guest can be approved again later.
