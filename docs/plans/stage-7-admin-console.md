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

## 7d. Other Admins, and old drafts

- **Admins page:** every platform Admin; **Add** (a username and a first password, shown once), **Reset password**, **Disable / Enable**. You can't disable yourself or the last active Admin.
- **Old drafts:** drafts nobody has changed for 30 days and that have no guests, oldest first, with **Delete** (the event, its tables, hosts and staff accounts; its address becomes free). Each asks to confirm.

## Order of work

Each PR on its own branch, micro-commits, reviewed by `pr-reviewer`, tested in the browser as the Admin and as an owner, merged as `Feature/<name>` when asked. The first commit on 7a's branch carries the fixes from the stage 5b review.
