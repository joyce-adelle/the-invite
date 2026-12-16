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

## 5b. Setting up the event, and asking to publish

**Decided (2026-12-17):** publishing needs the platform Admin's approval, given in the Admin console (whose first page this is); event #1's address is not protected from lookalikes.

### The wizard

`/manage/<address>/setup`, for the event's owner (and the Admin). After signing up, "Go to your event" lands here; a draft's dashboard links back to it until it is published. One step at a time (`?step=`), each saved as you go, with Back and Next:

1. **Details**: name, venue, colour of the day, time zone (the settings form).
2. **Design**: the library, with pictures (the settings chooser).
3. **Make it yours**: what the chosen design lets you change. Classic floral changes nothing (it is event #1's artwork). Plain has two lines on the front of the card (a small line and a large title, which start as "You are invited to" and the event's name) and a palette of colours; the card's text, its frame and the card email follow the colour. As built, the picture beside the form is an HTML guide to the front (the server can't draw a PDF as an image); "Download a sample card" gives the real one.
4. **Tables**: how many tables and seats each (the Hosts page's setting).
5. **Review and ask to publish**: a sample card with everything above, a checklist, and **Ask to publish**. While waiting it says so (the owner can still change things, or withdraw the request).

### What a design can offer

A design may declare, in its config:

- `front`: lines drawn on page 1 (each with a label, a length limit, a default, and where and how large it goes), so its template's page 1 has room for them;
- `palette`: named colours, each with the card's text colour and an email theme. The first is the default;
- `frame`: a border drawn in the chosen colour on both pages (so a colour change recolours it).

Classic floral declares none of these, so it prints exactly as before. New event fields: `cardLine1`, `cardLine2` (empty means the default), `cardColourKey` (an unknown key means the design's first colour). Each is checked against the event's design when saved, and the card falls back safely when the design changes.

### Approval

- New event fields: `publishRequestedAt` and `publishNote` (why it was declined, shown to the owner).
- **Ask to publish** (owner, draft only) sets the time; **Withdraw** clears it.
- `/admin` (platform Admin only; anyone else gets "not found"): the events waiting, oldest first, with owner's username and contact email, a link to look at the event, a sample card, and **Approve** (the event goes live) or **Decline** with a note (it stays a draft; the owner sees the note and can ask again). The old `/admin` → `/manage` redirect goes; old `/admin/<event>/…` links still redirect.
- Turning email to guests on stays the Admin's (stage 6 makes it something owners buy).

### As built

- `cardLook` and `frontLineText` in `config/designs.ts`; Plain's palette is forest green, navy, burgundy and charcoal, each with an email theme; the design tests check every colour's contrast.
- `parseCardLook` (`lib/validation/card-look.ts`) checks the owner's words and colour against the event's design; `updateEventLookAction`, `requestPublishAction` (with `withdraw`) in `lib/actions/event-settings.ts`; `approvePublishAction` and `declinePublishAction` in `lib/actions/admin.ts` (platform Admin only, event id must be a UUID).
- The setup page's Publish step has a short checklist (a venue; at least one host) that guides but doesn't block asking.
- `/admin` lists the waiting events; the event picker links to it for the Admin.
- The manage header no longer overflows a phone screen (the event name is cut short and "Sign out" becomes an icon).

### Order of work (micro-commits)

1. Schema and migration for the five fields.
2. Designs: `front`, `palette`, `frame`; Plain's template becomes plain paper; the card and email follow; the design tests cover every colour.
3. Data and actions: the card look, asking to publish and withdrawing, approving and declining.
4. The wizard pages.
5. The Admin page.
6. Tests, the browser as owner, Admin, manager and signed out, docs.

## 5c. The landing page (as built)

- `/` explains TheInvite (how it works in four steps, the card designs with their pictures) and links to **Create your event** and **Sign in**, noting it's open to invited organisers for now. It still lists no events: a guest who lost their link is told to open it from their message.
- Each account has one event, so the event list stays as it is.
- Polish: the Admin page's header says "Admin".

## Order of work

Each PR is micro-commits on its own branch, reviewed by `pr-reviewer`, tested in the browser as each kind of person, and merged as `Feature/<name>` when asked.
