# Stage 5: organisers, and the create-event wizard

**Goal:** a person we've allowed in can sign up, make their own event step by step (details, a design, their own touches, tables), see how the card will look, and publish it. Until now only the platform Admin could make an event, with a script.

**Decisions (from the user, 2026-12-17):**

- **Sign-up for the beta is a hard-coded list of test email addresses**, with no email verification and nothing else. Proper invitations come in stage 7 (the Admin console) and replace this.
- **Every account belongs to one event; signing up is creating an event** (see below).
- **An organiser publishes their own event**, with no cap, until payments arrive in stage 6.
- **Customising is text lines on page 1 and a colour from the design's own palette.** No uploads. Later (not this stage), an AI agent helps choose and visualise the card.
- **Three PRs:** 5a accounts, 5b the wizard, 5c the landing page and the organiser's event list.

**Out of scope:** email verification, password reset, invitations (stage 7); paying (stage 6); uploading images; the AI card helper; staff for the event (the owner adds them from the Accounts page, as now).

## Every account belongs to one event (decided 2026-12-17, replacing the first draft)

There is no person-level organiser account. **Signing up is creating an event**: it makes the event (a draft) and its **owner**, a staff account of that event like any other (`<address>:<username>`). The same person running two events signs up twice and has two accounts; the same email may be on any number of events.

- **The address comes from the event's name** (`slugFromName`: "Ada & Tunde's Wedding" → `ada-tundes-wedding`), with `-2`, `-3`… when it is taken, and `my-` in front of a reserved word. Nobody types it. It never changes.
- **Each event has its own sign-in page, `/e/<address>/login`**: username and password only, the event already set. Every "sign in" link and redirect for an event goes there (`routes.login({ event })`). `/login` stays for Admins and anyone who doesn't have the link.
- **After signing up** the owner sees their sign-in link and guest link, each with a Copy button, and is told to keep the sign-in link. The Accounts page shows the sign-in link to send to staff.
- **Email** is a contact address (`users.contact_email`), not how anyone signs in. Not verified.
- **Forgotten passwords:** for now the Admin resets an owner's password by hand, and an owner resets their staff's on the Accounts page (as before). A code sent to the owner's (then verified) email comes in stage 7.
- **A draft can be set up by its own staff** (the owner and managers), not only by the Admin, since the owner now makes it. Guests still can't see it. Publishing is 5b.

## 5a. Signing up (as built)

- `config/organisers.ts`: the beta's test emails (compared without case). Closed in production unless `ALLOW_TEST_ORGANISER_SIGNUP=true`, because nothing proves the email is the person's.
- `/signup`: the event's name (with the address it will get shown as you type), a username, an email and a password. `signUpAction` checks everything, then `signUpEventOwner` makes the draft event (10 tables of 10, Lagos time, email off) and its owner in one transaction, trying the next numbered address if another sign-up took it a moment before, and signs them in. An email that isn't listed gets one answer and nothing is made.
- `/e/<address>/login` (the guest pages moved into the `(guest)` route group so this page works for a draft, and says nothing about whether the event exists).
- Tests: `tests/sign-up.test.ts` (the list, addresses from names, the action, the one answer, the contact email's checks) and the role tests updated for drafts and the event's sign-in page.

**After review:**
- The repository is public, so the committed list holds only made-up `@example.test` addresses. Real testers' emails go in `ORGANISER_SIGNUP_EMAILS` on the server. Sign-up is open only when `NODE_ENV` is `development` or `test`, or `ALLOW_TEST_ORGANISER_SIGNUP=true`; anything else, unset included, keeps it closed.
- At most 5 sign-ups an hour per email. Addresses go `-2` … `-20`, then a random 4-character ending; if even those are taken the person is asked to change the name.
- The action says whether signing in worked; if not, the success screen sends them to the event's sign-in page.
- Check-in and door counts need a live event (`doorOpen`): a draft has no door, so nothing counted while setting up reaches the real numbers.
- Letters like ß, æ, œ, ø, ı, ł become ss, ae, oe, o, i, l in addresses.
- Left for 5b: whether publishing (or turning email on) should wait for a verified owner email or the Admin's approval, since neither the list nor the contact email is verified; and whether to reserve event #1's address against lookalikes (`iya-opeke-80-2`).

## 5b. The create-event wizard

The steps after sign-up, for the new event's owner, on the event's own pages. The event is already a draft, so a half-finished wizard is resumed by signing in. Steps:

1. **Basics**: already done at sign-up (the name, and the address from it); the time zone.
2. **The day**: venue and colour of the day (as in settings).
3. **Design**: the library, as in settings, with pictures.
4. **Make it yours**: the design's page-1 lines and its colour palette. A design says what can be changed; **classic floral changes nothing** (its artwork is event #1's and stays exactly as it is). Plain gets a headline and a second line on page 1, and a palette of approved colours; the card text and the card email follow the colour.
5. **Tables**: how many tables and seats per table (the guest numbers).
6. **Review and publish**: a sample card with their real details, then **Publish**.

What it needs: an owner may publish (draft to live); the draft is already writable by its staff (5a). New event fields for the page-1 lines and the colour (`cardLine1`, `cardLine2`, `cardColourKey`), checked against the design's own limits and palette. The wizard reuses `createEvent` and the existing settings actions.

## 5c. The landing page and the organiser's event list

- `/`: what TheInvite is, the designs, and sign-in and sign-up links, in place of the holding page.
- Each account has one event, so the event list stays as it is; the landing page links to sign-up.
- Small polish found while using it as an organiser.

## Order of work

Each PR is micro-commits on its own branch, reviewed by `pr-reviewer`, tested in the browser as each kind of person, and merged as `Feature/<name>` when asked.
