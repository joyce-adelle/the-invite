# Stage 7: the Admin console

**Goal:** the platform Admin runs TheInvite from `/admin` instead of scripts and hard-coded lists: who may sign up, every event, owners, other Admins, and old drafts. Owners can get back in when they forget their password.

**Decided (2026-12-16):** payments (stage 6) are skipped for now. Organisers are invited by an emailed link. Owners recover a password with an emailed 6-digit code. Once approved, an owner may change their event freely (the console shows recent changes). The console has all events with actions, owner accounts, other Admins, and draft cleanup.

**Out of scope:** payments and anything an owner buys (email to guests stays the Admin's switch); a verified email for managers and door staff (their owner resets them, as now); uploading designs.

## The console

`/admin`, for platform Admins only (signed out goes to sign in; anyone else gets "not found"). A small menu: **Overview** (events waiting to be published, and live events changed in the last 7 days), **Events**, **Invites**, **Admins**, **Old drafts**. Every page and action checks for an active platform Admin first.

Old event #1 links under `/admin/...` (hosts, accounts, support, guests) still redirect. The catch-all `/admin/<event>/...` redirect goes: those addresses only ever existed in development before this stage, and it would hide the console's own pages.

## 7a. Events and owner accounts

- **Events:** every event, newest first, with status, owner (username and contact email), guests approved, created and last changed, and a search by name or address. Actions: **Publish** (a draft or an ended event), **End** (a live event), **Email to guests on/off**, and **Open** (the event's manage pages, as the Admin can already). Each asks to confirm and is refused if the event changed since the page was loaded.
- **Owner accounts:** on each event, its owners: **Reset password** (a new one shown once, to pass on) and **Disable / Enable** (signs them out everywhere). An Admin is never disabled from here.
- **Overview's recent changes:** live events whose details or card changed in the last 7 days, newest first, so the Admin can look.

**As built (7a):** `lib/data/platform.ts` (every event with owners and approved-guest counts; status and email changes guarded by the `updatedAt` the Admin saw; owner reset and disable), console actions in `lib/actions/admin.ts`, and pages `/admin`, `/admin/events`, `/admin/events/<id>` sharing `AdminShell` (the Admin check runs before any page data is read). "Publish" also reopens an ended event. Tests: `tests/admin-console.test.ts`.

## 7b. Invites

- New table `organiser_invites`: email, a random token (only its hash is stored), who sent it, when, when it expires (14 days), and when it was used or cancelled.
- **Invites page:** send an invite (an email address; an email goes out through Resend with the sign-up link), and see pending, used and expired invites, with **Resend** (a new link; the old one stops working) and **Cancel**.
- **Sign-up** needs a valid invite: `/signup?invite=<token>`. The email comes from the invite and can't be changed. Using it marks the invite used, and the owner's contact email is **verified** (`users.contact_email_verified`). One invite makes one event; the Admin sends another for another event.
- The hard-coded test list and its switches (`config/organisers.ts`, `ORGANISER_SIGNUP_EMAILS`, `ALLOW_TEST_ORGANISER_SIGNUP`) go. Tests make invites.

**As built (7b):** `organiser_invites` (migration `20261218120000_organiser_invites`, with checks on the email's and hash's shape and on used-or-cancelled) and `users.contact_email_verified`; `lib/invites.ts`; the Invites page with Send invite, Send again (works for an expired invite too) and Cancel; after sending, the link is shown once to copy, and if the email couldn't go the Admin is told to send it themselves. Sign-up uses the invite inside its transaction, so of two sign-ups racing on one link only one makes an event. The hourly sign-up limit went with the list: each invite makes one event.

After review: an invite is used only with the link it was opened with (a "Send again" or cancel in between makes the sign-up fail); the sign-up page sends no referrer; one working link per address (Send again it instead); Send again asks first; the sign-up page is replaced in the history; changing a contact email clears its "verified" flag (a database trigger), so 7c's codes only go to proved addresses. Resend's click tracking should be off for the sending domain, or the invite links pass through its tracking host. Open question: how long to keep old invites.

## 7c. Forgotten passwords (owners)

- **"Forgot password?"** on the event's sign-in page. The owner gives their username; if it is an owner of that event with a verified email, a 6-digit code is emailed (valid 10 minutes, 5 tries, the last one sent is the only one that works). The page says the same thing whether or not anything was sent.
- Entering the code and a new password resets it, signs them out everywhere else, and signs them in.
- Managers and door staff are told to ask the event's owner (who resets them on the Accounts page).
- Rate limits: a few codes per account per hour, and tries per code.

**As built (7c):** `owner_reset_codes` (migration `20261218140000_owner_reset_codes`): only an HMAC of the code with `BETTER_AUTH_SECRET`, bound to the account. `lib/password-reset.ts` sends a code only to an owner of that event whose account belongs to it, is enabled and has a verified contact email; at most 3 an hour; 10 minutes and 5 tries; only the newest works; a reset ends every session and every other code, then signs them in. `/e/<address>/forgot-password` (linked from the event's sign-in page). Asking always gets the same answer; a code that can't be used always gets the same refusal. Tests: `tests/password-reset.test.ts`.

After review: at most 10 wrong codes a day per account (then no code works until the day passes, or the Admin resets it), a try is taken before the code is compared (so a burst of guesses can't pass 5), codes are made one at a time per account (so a burst can't pass 3 an hour), at most 100 codes an hour across the platform, a per-address (IP) limit on both steps (in memory, so per server), the code is sent after the answer so timing doesn't reveal owners, a code whose email failed is taken back, the owner is emailed when their password changes, and the HMAC carries a purpose label. Not done: binding a code to the browser that asked for it, so **someone who knows an owner's username can lock them out of self-service reset for a day** (and, with many usernames, use up the platform's 100 codes an hour); signing in with the current password still works, and the Admin can reset them from the console. Per-IP limits aren't shared between servers. The per-IP limit reads `CLIENT_IP_HEADER` (set it to your host's own client-address header), else `x-real-ip`, else the right-most `x-forwarded-for` entry.

## 7d. Other Admins, and old drafts

- **Admins page:** every platform Admin; **Add** (a username and a first password, shown once), **Reset password**, **Disable / Enable**. You can't disable yourself or the last active Admin.
- **Old drafts:** drafts nobody has changed for 30 days and that have no guests, oldest first, with **Delete** (the event, its tables, hosts and staff accounts; its address becomes free). Each asks to confirm.

**As built (7d):** `lib/data/platform-admins.ts` (list, add with a first password shown once, reset, disable or enable; never yourself, never the last active Admin, checked under a lock), `listOldDrafts` and `deleteOldDraft` in `lib/data/platform.ts` (a draft untouched for 30 days with no guests and no request to publish, as the Admin saw it; its staff accounts go with it; an invite that made it keeps its record), and **Delete** for an invite that ran out or was cancelled (the user's choice, 2026-12-16: a button, no automatic clean-up). The console menu scrolls under the header on a phone.

After review: an Admin can't reset their own password (it signed them out before they saw it, and could leave nobody able to sign in); the acting Admin is checked again under the lock, so one disabled a moment ago can't act; a draft counts as old only if nobody from the event has signed in for 30 days either (hosts, tables and accounts don't change the event's own date), and one with help requests or door counts is kept like one with guests; the event row is locked before deleting, so a guest added meanwhile waits and the delete is refused cleanly.

## Order of work

Each PR on its own branch, micro-commits, reviewed by `pr-reviewer`, tested in the browser as the Admin and as an owner, merged as `Feature/<name>` when asked. The first commit on 7a's branch carries the fixes from the stage 5b review.
