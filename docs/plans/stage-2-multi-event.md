# Stage 2: many events in one app

**Goal:** TheInvite holds any number of events in one database. Every guest, host, table, help request, door count and staff role belongs to exactly one event, and nobody can see or change another event's data. The finished first event (Ìyá Òpékè @ 80) becomes event #1, archived and read-only.


> **Renamed after PR 3.** "Admin" now means the platform's own people (the old *super admin*, `users.role = super_admin`). The people who run one event are **managers**, and the pages they use are at `/manage/<address>`. Read this plan with that in mind: wherever it says an event's *admin* or the `ADMIN` role it now means *manager* (`MANAGER`, migration `20261216120000_event_role_manager`); `/admin/<address>/…` is `/manage/<address>/…`; `/admin/login` is `/login`; `lib/admin-session.ts` is `lib/session.ts`; `host-admin` is `host-management`; and `createdByAdmin` is `createdByManager`. Old `/admin/…` links redirect. The README's "Who's who" table is the current vocabulary.

**Out of scope:** organiser sign-up and the create-event wizard (stage 5), designs (stage 4), editing event details in the app (stage 3), payments (stage 6) and the platform console (stage 7). In this stage only the platform super admin creates events, with a script.

**Done when:**
- every query is scoped to an event;
- the database itself refuses records that point across events;
- event #1 works under its new addresses;
- the isolation tests (section 8) pass.

---

## 1. Principles

1. **The event comes from the URL. Who you are comes from the session. What you may do comes from the database.** The server never trusts an event id sent by the browser. Every page and action resolves the event from its URL slug, then checks the signed-in user's membership in that event.
2. **Every data function takes `eventId` and filters on it.** Looking a record up by id alone becomes "this id in this event". A guest id from another event behaves exactly like an id that doesn't exist.
3. **The database refuses cross-event links.** Foreign keys include `event_id`, so a guest can't be seated at another event's table or invited by another event's host, even if the code has a bug.
4. **Event roles are separate from the platform role.** Being an admin of one event gives no power over any other event, or over accounts that aren't that event's own.

## 2. Data model

### New: `Event`

```prisma
enum EventStatus {
  DRAFT      // being set up; not visible to the public
  PUBLISHED  // live: public pages take requests, staff work normally
  ARCHIVED   // over: read-only for everyone, public pages say it has ended
}

model Event {
  id            String      @id @default(uuid()) @db.Uuid
  /// The public address, /e/<slug>. Lowercase letters, digits and hyphens (CHECK constraint).
  slug          String      @unique
  name          String
  /// IANA zone, e.g. "Africa/Lagos". Dates on admin pages are shown in it.
  timeZone      String      @map("time_zone")
  status        EventStatus @default(DRAFT)
  /// Absorbs the old single-row EventSettings.
  maxTables     Int         @map("max_tables")
  seatsPerTable Int         @map("seats_per_table")
  /// Off: no card is ever emailed automatically; admins download cards and share them.
  emailEnabled  Boolean     @default(false) @map("email_enabled")
  createdAt     DateTime    @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt     DateTime    @updatedAt @map("updated_at") @db.Timestamptz(3)

  hosts            Host[]
  tables           Table[]
  guests           Guest[]
  supportRequests  InvitationSupportRequest[]
  physicalArrivals PhysicalArrival[]
  members          EventMember[]
  staffAccounts    User[] @relation("OwnerEvent")

  @@map("events")
}
```

`EventSettings` is dropped, and its two numbers move onto `Event`.

`emailEnabled` comes in now, because adding the column later would mean another migration of every event. Its behaviour is one line (section 6).

### Every event's data gets `eventId`, with composite keys

| Model | Change |
|---|---|
| `Host` | + `eventId`, + `slug`. `@@unique([eventId, slug])` for URLs, `@@unique([eventId, id])` as the target of composite foreign keys. **`id` stays a text primary key:** existing hosts keep their current ids (which are slugs today), and new hosts get a UUID. The public URL now uses `slug`, never `id`, so ids can be anything. This avoids rewriting `guests.invited_by` and `tables.host_id`. |
| `Table` | + `eventId`. The primary key goes from `number` to **`(eventId, number)`**, so every event has its own tables 1…n. `hostId` becomes a composite FK `(eventId, hostId) → Host(eventId, id)`. |
| `Guest` | + `eventId`. `normalizedName` is unique **per event**: `@@unique([eventId, normalizedName])`. `(eventId, invitedBy) → Host(eventId, id)`. `(eventId, tableNumber) → Table(eventId, number)`. `checkInToken` stays unique across the whole app (it's random, and the QR URL carries only the token). |
| `PhysicalArrival` | + `eventId`. `(eventId, tableNumber) → Table(eventId, number)`. |
| `InvitationSupportRequest` | + `eventId` (simple FK). Index `(eventId, status, createdAt)`. |

**About the composite foreign keys.** `Guest.eventId` is shared by three relations (event, host, table). Prisma allows a field to appear in more than one relation. When `tableNumber` is null, Postgres's default `MATCH SIMPLE` skips the table FK check, which is what we want for pending guests. All of these relations use `onDelete: Restrict`, so Prisma never tries to null out `eventId`. Run `prisma validate` on the first draft of the schema to confirm.

Every existing index that starts with `status` or `hostId` gets `eventId` in front, for example `@@index([eventId, status, tableNumber])`, because every list and count is now per event.

### New: `EventMember` and the platform role

```prisma
enum EventRole {
  OWNER     // today's super_admin powers, for this event only: hosts, tables, admins
  ADMIN     // today's admin: guests, cards, help requests, check-in accounts
  CHECK_IN  // today's check_in: the door pages only
}

model EventMember {
  eventId   String    @map("event_id") @db.Uuid
  event     Event     @relation(fields: [eventId], references: [id], onDelete: Restrict)
  userId    String    @map("user_id")
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  role      EventRole
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  @@id([eventId, userId])
  @@index([userId])
  @@map("event_members")
}
```

`User` changes:
- `role` (Better Auth's admin plugin) now means the **platform** role only: `super_admin` or `user`. A CHECK constraint enforces those two values, and the default is `user`.
- New `ownerEventId String? @db.Uuid`, set on **staff accounts made inside an event** (the username accounts for admins and door staff). Such an account belongs to that event alone. It can only ever be a member of that event, and only that event's owners and admins can disable it or reset its password. Organiser accounts (stage 5) leave it null.

### Usernames are per event

Two events can each have a "door1". Better Auth's username column is unique across the whole app, so a staff account's stored username is qualified with its event's slug:

| Account | `users.username` (what Better Auth signs in with) | `users.display_username` (what people see) |
|---|---|---|
| Staff of an event (`ownerEventId` set) | `iya-opeke-80:door1` | `door1` |
| Platform accounts (you; organisers sign in by email from stage 5) | `admin` (no colon) | `admin` |

- **Format:** the name part keeps today's rule (3–30 letters, numbers, underscores or dots). Slugs have no dots or colons, so the first `:` always separates the two parts.
  - Better Auth's `username()` plugin gets a `usernameValidator` that allows an optional `<slug>:` prefix.
  - Its `maxUsernameLength` is raised to cover the prefix.
  - The 30-character limit on the name part is checked in [lib/validation/account.ts](../../lib/validation/account.ts).
- **Signing in:** staff sign in at `/admin/login?event=<slug>`. The staff accounts page shows that link to copy. The form has an **Event** field, filled in from the link and remembered on the device, and sends `<slug>:<name>`. With no event, it signs in a platform account. A wrong event and a wrong password give the same "incorrect username or password".
- **Event slugs never change once the event is created,** because staff usernames contain them. (This was already true in practice: the slug is also the public address.)
- **Existing accounts:** the PR 2 migration prefixes every `admin` and `check_in` username with `iya-opeke-80:`. Their display names stay the same, and event #1's staff sign in with event `iya-opeke-80`.

## 3. Roles and access

### Who can do what

| | Platform super admin | OWNER | ADMIN | CHECK_IN |
|---|---|---|---|---|
| See or act in any event | ✓ (treated as OWNER everywhere) | own event | own event | own event |
| Guests, cards, help requests, dashboard | ✓ | ✓ | ✓ | |
| Hosts, tables, table settings | ✓ | ✓ | | |
| Add, disable or reset the event's admins | ✓ | ✓ | | |
| Add, disable or reset the event's check-in accounts | ✓ | ✓ | ✓ | |
| Door pages (scan, printed cards, progress) | ✓ | ✓ | ✓ | ✓ |
| Create events, change an event's status | ✓ | | | |

As today, nobody can change their own account, an OWNER, or a platform super admin from the event's staff page.

### Code

- [lib/roles.ts](../../lib/roles.ts) becomes `EventRole` plus a rank (`CHECK_IN < ADMIN < OWNER`) and `isPlatformSuperAdmin(user)`. It stays importable by client code.
- New `lib/event-access.ts`, replacing the helpers in [lib/admin-session.ts](../../lib/admin-session.ts):

  ```ts
  // Pages: redirects (sign-in, picker, or the user's own area) when access fails.
  requireEventRole(slug: string, min: EventRole, opts?: { write?: boolean })
    → { session, event, role }

  // Server actions and route handlers: returns null instead of redirecting.
  getEventAccess(slug: string, min: EventRole, opts?: { write?: boolean })
    → { session, event, role } | null
  ```

  - **One query:** the event by slug, joined to the caller's membership. Wrapped in React `cache()` so it runs once per request.
  - **Unknown event and "not a member" look the same:** both are not-found. That way a slug can't be used to probe whether an event exists.
  - **`write: true`** also refuses events that aren't PUBLISHED, with "This event has ended and can't be changed." DRAFT events are writable only by the platform super admin until the stage 5 wizard exists.
  - Platform super admins pass every check with the effective role OWNER.
- **Server actions** take the event slug as their first argument. They call `getEventAccess` and pass the resolved `event.id` (never anything else from the browser) into the data layer.

### Better Auth

- In [lib/auth.ts](../../lib/auth.ts), `adminRoles: ["super_admin"]`. **Only the platform super admin gets Better Auth's admin API.** Today every event admin has it, which is fine with one event but would let one event's admin ban another event's users.
- `defaultRole: "user"`, and `appName: "TheInvite"`.
- Staff management in [lib/staff-accounts.ts](../../lib/staff-accounts.ts) no longer forwards the acting admin's headers to Better Auth. It checks the event role in our own code first, then:
  - **Create:** `auth.api.createUser` called with no headers. Better Auth 1.7.9 allows this from the server. In the same transaction, set `ownerEventId` and add the `EventMember` row.
  - **Disable / re-enable:** set `banned` through `(await auth.$context).internalAdapter.updateUser`, then `internalAdapter.deleteUserSessions(userId)`. Better Auth's sign-in still refuses banned users however the flag was set.
  - **Reset a password:** `ctx.password.hash`, then `internalAdapter.updatePassword`, then `deleteUserSessions`.
  - **The target must have `ownerEventId === event.id`.** Anything else is not-found.
- [app/api/auth/[...all]/route.ts](../../app/api/auth/[...all]/route.ts) keeps its allow-list (sign-in and sign-out only).

### As built in PR 2 (where it differs from the above)

- **Staff accounts are written by the app, not through Better Auth's internal adapter.** `insertStaffAccount` creates the user, its password hash (Better Auth's own hasher) and its membership in one write, the same way the seed makes the platform admin. Disabling sets `banned` and deletes the account's sessions; resetting a password replaces the credential's hash and deletes its sessions. Better Auth's admin API is configured for the platform super admin only (`adminRoles: ["super_admin"]`), and the tests prove an event's owner can't call it.
- **The staff functions take the request's headers and the event** (`createStaffAccount(headers, event, …)`), and work out the caller's role in that event from their own session before anything else. The server actions pass the event from their access check.
- **The placeholder email carries the event too** (`door1@<slug>.staff.invalid`): Better Auth needs a unique email on every account, and `door1@check-in.invalid` would collide between events.
- **The old `requireAdmin()`, `requireCheckIn()` and `requireSuperAdmin()` keep their places** until PR 3, checking the person's role in `getCurrentEvent()`; `requireSuperAdmin` is now `requireOwner`. PR 3 replaces them with the slug-based `requireEventRole`.
- **The `write` option** (an ended event is read-only, a draft only for the platform super admin) exists in `accessFor` and is tested, but isn't applied to any action until PR 3 gives them an event address.
- **Database guards beyond the plan:** event staff are never platform super admins; a username carries a colon exactly when the account belongs to an event; and a trigger keeps a staff account out of every event but its own. After the PR 1 and 2 review (`20261215140000_event_actor_checks`), triggers also require that whoever checked a guest in or counted printed cards belongs to that event (or is the platform super admin), that a staff username starts with its event's address, and that an event's address never changes. They check a row when it is written or its person changes, never afterwards, so history survives someone leaving.
- **Migration fixes from the same review:** an account with no username (or an empty one) is left out of event #1, with no membership and no powers, instead of aborting the migration; and a database with no hosts gets no event #1, because the settings row an earlier migration creates doesn't count as data. `tests/migrations.test.ts` runs both migrations over awkward pre-event rows in a scratch database.
- **Where an account is neither staff nor platform** (an organiser, from stage 5), it has no `ownerEventId`, may be a member of several events, and is listed in each but never changed from any of them (`managed: false`).

### As built in PR 3 (where it differs from the above)

- **Client components get the event from a context** (`useEvent()`, provided by the admin, door and public layouts after access is checked) instead of props, and call actions with its address as the first argument. The address only says *which* event: every action checks the person's role in it and that it can be changed before anything else, and nothing takes an event id from the browser.
- **`requireEventRole(slug, min)`** redirects a signed-out visitor to that event's sign-in, someone with too little role to where theirs belongs, and treats a stranger and a missing event alike (not found). **`requireEventWrite`** adds the ended-event refusal as a message, not a redirect. `getCurrentEvent` and the old `requireAdmin` / `requireOwner` / `requireCheckIn` helpers are gone.
- **A QR code still carries only its token.** `getEventOfCheckInToken` finds the event; the page and the action check the person's role in *that* event. A code of another event, one that is nobody's, and a stranger all get the same restricted page (a hint appears if they are signed in, the same for all three).
- **Reserved addresses** (`login`, `hosts`, `accounts`, `support`, `guests`, `new`, `api`, `admin`, `e`, `check-in`, `invite`, `event`, `printed`, `progress`) are refused in code and by a database check (`20261215150000_event_slug_reserved`), because the redirects for event #1's old links and `/admin/login` sit beside event addresses.
- **Dashboard filters carry their event** (`DashboardFilters.slug`) so the server components that build links need no extra props; dates are formatted in the event's time zone from the event context.
- **The email switch has a reason on "not emailed"** (`MANAGER_ADDED` or `EMAIL_OFF`), and a manual send in an email-off event is refused with `EMAIL_OFF`. Bulk "download all cards" is still stage 3.
- **From the PR 3 review:** a refusal says why for the event's status (`eventNotEditableReason`: an ended event "has ended", a draft "isn't open yet"), and admin and door pages show a status notice for a draft or ended event so nothing looks changeable and then fails. The sign-in page shows its form to a signed-in person who followed a guest's code with no event (`lib/login-redirect.ts`), so someone signed in to a different event can sign in as another account instead of being bounced back to the restricted page. `event:create` removes the draft it just made if the owner step fails.
- **Left for later:** the card's design and venue text are still `config/event.ts`'s single design (stage 3 and 4); organisers can't make or publish events themselves (stage 5).

## 4. Addresses

| Today | Stage 2 |
|---|---|
| `/` (host grid) | `/` is a holding page ("TheInvite: invitations for your event", sign-in link). Marketing comes in stage 5. |
| `/invite/[hostId]` (+ `/received`, `/help`) | `/e/[slug]` (host grid), `/e/[slug]/invite/[hostSlug]` (+ `/received`, `/help`) |
| `/admin` | `/admin`: event picker. Shows your events (all of them for a super admin), and goes straight into the event if you're in exactly one. |
| `/admin`, `/admin/hosts`, `/admin/hosts/[id]`, `/admin/accounts`, `/admin/support` | `/admin/[slug]`, `/admin/[slug]/hosts`, `/admin/[slug]/hosts/[hostId]`, `/admin/[slug]/accounts`, `/admin/[slug]/support` |
| `/admin/guests/[id]/access-card` | `/admin/[slug]/guests/[id]/access-card` |
| `/admin/login` | unchanged (titled "TheInvite") |
| `/check-in/[token]` | **unchanged**: QR codes carry only the token. The page finds the guest's event, then checks membership (section 5). |
| `/check-in` | picker for door staff, or straight into the event if you're in exactly one |
| `/check-in/printed`, `/check-in/progress` | `/check-in/event/[slug]/printed`, `/check-in/event/[slug]/progress`, plus `/check-in/event/[slug]` (scan instructions). The fixed `event` segment can't clash with `[token]`. |

- **Old links** for event #1 are redirected in `next.config.ts` with `redirects()`:
  - `/invite/:path*` → `/e/iya-opeke-80/invite/:path*`
  - `/check-in/printed` → `/check-in/event/iya-opeke-80/printed`
  - `/check-in/progress` → `/check-in/event/iya-opeke-80/progress`

  The redirects are temporary (`permanent: false`) so they can be removed later.
- **Public pages:**
  - DRAFT events show not-found.
  - ARCHIVED events show "This event has ended" and no form.
  - The request and help actions also refuse anything that isn't PUBLISHED, in case someone posts to them directly.
- **`revalidatePath` calls** become `/admin/${slug}`, `/e/${slug}` and so on.
- **Asset tracing:** `outputFileTracingIncludes` in `next.config.ts` matches `/admin/**`, which still covers the new admin paths, so the card template and font keep being bundled.

## 5. Door check-in across events

The QR token is unique across the app, so `/check-in/[token]` keeps working without the event in the URL. That makes it the riskiest page for leaks.

- **Viewing:** `getCheckInView(token)` returns the guest with its `eventId`. The page then calls `getEventAccess` for that event at role CHECK_IN or higher. **If the signed-in staff member isn't in that event, they get the same generic "restricted" page as a stranger.** It doesn't confirm the code is real, and doesn't name the event.
- **Confirming:** `checkInGuest(eventId, token, userId)` adds `eventId` to the conditional update. The action resolves the event from the token, checks membership, then calls it. Even if a membership check were missed, the update can't touch another event's guest.
- **Printed cards and progress** take the event from their URL. Table lookups use `(eventId, number)`.

## 6. Other behaviour

- **Event name and timezone** come from the `Event` row, everywhere [config/event.ts](../../config/event.ts) `event` is used today:
  - email subject and body ([lib/access-card.ts](../../lib/access-card.ts))
  - admin header ([components/layout/admin-shell.tsx](../../components/layout/admin-shell.tsx))
  - date cells ([components/app/admin/date-cell.tsx](../../components/app/admin/date-cell.tsx); the timezone is passed down as a prop)
  - public headers
- **The card design stays in `config/event.ts` as `accessCard`** for now. It is event #1's design, and stage 4 turns it into design #1 in the library. Test events made in this stage will print event #1's venue text. That's acceptable until stage 3.
- **Email switch:** `deliverAutomatically` in [lib/invitations.ts](../../lib/invitations.ts) skips sending when `guest.createdByManager || !event.emailEnabled`. Manual **Send access card** is hidden when email is off. Bulk "download all cards" is stage 3 work.
- **Locks are per event:**
  - `seating:${hostId}` is fine as it is, because host ids are unique across the app.
  - `'hosts'` → `hosts:${eventId}`.
  - `guest-name:${base}` → `guest-name:${eventId}:${base}`.
- **New hosts** get `id = uuid()` and `slug = slugify(name)`. The slug is unique within the event, with `-2`, `-3`… on a clash (today's rule, now per event).
- **Making events (stage 2 only):** `npm run event:create -- --name "…" --slug … --time-zone … --tables 20 --seats 10 --owner <username>` creates a DRAFT event with its tables 1…n, and makes `<username>` its OWNER. Then `npm run event:status -- <slug> published`. Both are thin scripts over a `createEvent()` data function that the stage 5 wizard will reuse.

## 7. Migrating the existing database

There's no live traffic (event #1 is over), so this is plain Prisma migrations with hand-written SQL, applied after a backup. Steps 1–6 and 8 are PR 1's migration and step 7 is PR 2's; they reach production together, in one deploy.

**Before:**
1. Take a full backup of production with `pg_dump`.
2. Restore it into a local database and run the migration and the test suite against that copy first.

**The migrations (each one transaction):**
1. Create `events`. Insert event #1:
   - slug `iya-opeke-80`, name `Ìyá Òpékè @ 80`, time zone `Africa/Lagos`
   - `max_tables` and `seats_per_table` copied from `event_settings`
   - `status = 'ARCHIVED'`, `email_enabled = true`
2. Add nullable `event_id` to `hosts`, `tables`, `guests`, `physical_arrivals` and `invitation_support_requests`. Set it to event #1, then make it `NOT NULL`.
3. Hosts: `slug = id`. Add unique `(event_id, slug)` and `(event_id, id)`.
4. Drop the foreign keys that point at `tables(number)` (from guests and physical_arrivals), and the one from `tables.host_id` to hosts.
   - Change `tables_pkey` to `(event_id, number)`.
   - Recreate all three as composite foreign keys, plus `guests (event_id, invited_by) → hosts (event_id, id)`.
5. Guests: drop the unique index on `normalized_name`, and add unique `(event_id, normalized_name)`. Rebuild the status indexes with `event_id` first.
6. Drop `event_settings`.
7. Accounts:
   - Create `event_members`. Copy each account's role across as OWNER (`super_admin`), ADMIN (`admin`) or CHECK_IN (`check_in`) of event #1.
   - `admin` and `check_in` accounts get `owner_event_id` = event #1, and their usernames get the `iya-opeke-80:` prefix (section 2).
   - Then every `users.role` becomes `'user'`, and the CHECK constraint becomes `('super_admin', 'user')`.
8. Keep the existing CHECK constraints, such as approved guests must have a table and arrivals are positive. Add `events_slug_format` and `events_positive` (tables and seats > 0).

**Least privilege by default:** the migration makes nobody a platform super admin. Today's super admins become OWNERs of event #1 only.

**After:**
- `npm run db:seed:admin` promotes `ADMIN_USERNAME` (you) to platform super admin. It now never touches hosts or events.
- **Seeds:**
  - [prisma/seed.ts](../../prisma/seed.ts) (development) creates **two** events with overlapping table numbers, guest names and host names, so local work always exercises isolation.
  - [prisma/seed-prod.ts](../../prisma/seed-prod.ts) and `prod-hosts.ts` are retired. Event #1's data already lives in the database, and the scripts' checks only describe that event.

## 8. Isolation tests (new `tests/event-isolation.test.ts`)

The tests set up two events, A and B, each with an owner, an admin, a check-in account, hosts, tables 1…n, and approved, pending and checked-in guests. Some guests and hosts share names across the two events, and the table numbers overlap.

**Data layer and actions** (A's admin acting on B's ids gets not-found and nothing changes):
- get, approve, reject, cancel, edit, change table, resend and download a guest
- a guest's access card route
- host rename, hide and delete; assign a table; change a table's type; table settings
- resolve a help request; undo a physical arrival

**Lists and counts:** A's dashboard counts, guest lists, help-request lists and notifications, host overview, check-in progress and recent arrivals contain only A's data.

**Door:**
- A's check-in account opening B's token sees the generic restricted page.
- Confirming B's token as A's staff is refused, and B's guest is unchanged.
- A's printed-card lookup can't find or record against B's table with the same number.

**Accounts:**
- A's admin can't list, disable or reset B's staff, B's owner, or an organiser account.
- A's admin can't call Better Auth's admin endpoints, directly or through the app.
- A and B can each have a staff account called `door1`. Each signs in only with its own event, and B's `door1` can't sign in with A's event and B's password.
- A's ADMIN can't reach host management; A's OWNER can.
- The platform super admin can act in both events.

**Database:** inserting a guest of A seated at B's table, or invited by B's host, fails with a foreign key error. The same `normalizedName` is allowed in A and B but not twice in A.

**Status:** an ARCHIVED event refuses every write action and public request. A DRAFT event is not-found to the public.

**Concurrency** (existing tests, re-run per event): approvals in A and B don't block each other, and two approvals in A still can't overfill a table.

All existing tests are updated to create their own event and pass its id.

## 9. Order of work (each a separate PR that leaves the app working)

1. **Schema, migration and data layer.**
   - Add `Event` with composite keys, and give every `lib/data/*` function an `eventId` parameter.
   - A temporary `getOnlyEvent()` keeps the current URLs working against event #1.
   - Update the seeds and existing tests.
2. **Roles and accounts.**
   - `EventMember`, the platform role, and `lib/event-access.ts`.
   - Better Auth `adminRoles` set to super admin only, and staff management through our own checks.
   - Role and account tests.
3. **Addresses.**
   - `/e/[slug]`, `/admin/[slug]`, `/check-in/event/[slug]`, the pickers and the redirects.
   - Event name and timezone from the database, archived and draft behaviour, and the email switch.
   - Remove `getOnlyEvent()`. Add the `event:create` and `event:status` scripts.
4. **The isolation suite** (section 8), a production rehearsal on a restored backup, and a README update.

Then deploy:
1. Back up the production database.
2. Run `npm run db:deploy`.
3. Run `npm run db:seed:admin`.
4. Sign in and check event #1 under `/admin/iya-opeke-80`.

## 10. Decisions taken here (say if any is wrong)

- Event #1's slug is **`iya-opeke-80`**.
- The migration makes no platform super admins. `db:seed:admin` makes only `ADMIN_USERNAME` one, and any other current super admin becomes an OWNER of event #1 only.
- Staff usernames are unique **within an event**, not across the app (section 2). Event slugs are fixed once the event is created.
- Host ids stay as they are, and slugs are new. Table numbers are per event.
- Event #1 is ARCHIVED (read-only). A super admin can set it back to PUBLISHED with `event:status` if something ever needs fixing.
- Event #1 shows "This event has ended" at `/e/iya-opeke-80`.
