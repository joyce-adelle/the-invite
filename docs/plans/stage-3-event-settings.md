# Stage 3: event settings, and downloading every card

**Goal:** an event's own details live on the event and can be edited in the app, and an event that doesn't email can hand over all its cards at once.

Two gaps from stage 2 close here:

- the card still prints event #1's venue and "colour of the day" (they are written into `config/event.ts`), so no other event could use cards;
- "download all cards" was promised for events without email, and doesn't exist yet.

**Out of scope:** the card's artwork and labels as a design library (stage 4), the template's page 1 (still event #1's), organisers publishing their own events (stage 5), the email switch and seat count as things an owner can buy (stage 6; for now only the platform Admin changes them).

## 1. What is stored

Two new optional fields on `Event`, both plain text:

| Field | Printed on the card as | Rules |
|---|---|---|
| `venue` | under **Location**, wrapped onto up to two lines, shrunk and finally shortened with "…" if it still doesn't fit | at most 120 characters |
| `colourOfTheDay` | under **Colour of the day** | at most 60 characters |

Empty means "leave that block off the card", label included. Event #1 is backfilled with the text it prints today, so its cards come out the same. Text is printed in capitals, as the card shows every value.

`name` and `timeZone` were already on the event; they become editable. The address (`slug`) never changes, because staff usernames contain it.

## 2. Who can change what

| | Platform Admin | Owner | Manager |
|---|---|---|---|
| name, venue, colour of the day, time zone | yes | yes | no |
| address, status, email on/off, number of tables and seats per table | Admin only (script today; tables and seats are on the Hosts page for owners) | see below | no |

The same rule as every other change applies: an ended event is read-only for everyone, and a draft can only be changed by the platform Admin until owners can publish (stage 5). So an owner edits settings once the event is live.

## 3. The page

`/manage/<address>/settings`, for owners (and the Admin), linked from the manage header:

- a form for name, time zone, venue and colour of the day, saved by a server action that checks the event, the role and that the event can be changed before anything else;
- the facts that aren't theirs to change, shown read-only: address, status, email on or off, tables and seats;
- **Download a sample card**: a card for "Sample Guest" with this event's real text, so a venue that is too long can be seen before guests get cards.

Managers don't see the link, and are sent back to the dashboard if they open the address.

## 4. Downloading every card

`GET /manage/<address>/cards` returns one ZIP with a PDF per approved guest, for managers and owners, ended events included (it is a read). `?host=<id>` limits it to one host. The files are named `Table 03 - Tunde Bakare.pdf` so a folder sorts by table; duplicate names get `(2)`, `(3)` and so on.

Built as a stream: each card is made, written and dropped, so a big event never holds hundreds of PDFs in memory. The ZIP writer is small and has its own tests (it stores, it doesn't compress, because the PDFs are already compressed).

A **Download all cards** button sits on the dashboard (it follows the host filter) when the event has approved guests. When email is on, it still works: it is a convenience, not a replacement for emailing.

## 5. Order of work (micro-commits on one branch)

1. Schema, migration (with event #1's backfill) and the data layer.
2. The card reads the event's venue and colour; `config/event.ts` loses them.
3. Validation, the update action and the settings page.
4. The sample card.
5. The ZIP writer, the route and the dashboard button.
6. Tests, README and this plan's "as built" notes.

## 6. As built (where it differs from the above)

- **Owners edit settings only while the event is live**, as planned, but the page itself opens for an owner of a draft or ended event too; the form is disabled and the status notice says why. The platform Admin can edit a draft.
- **The table-count switch stayed on the Hosts page** (Table settings). The settings page links to it instead of repeating it.
- **Table numbers in file names are padded to the event's own width**: an event with 6 tables names files `Table 1 - …`, one with 80 `Table 01 - …`.
- **The ZIP is read by every tool tried**: the system `unzip -t`, Python's `zipfile` and macOS's own extractor, with Yorùbá file names intact. (Terminal `unzip -l` on a Mac shows such names garbled; the names inside are correct.)
- **A card that fails is left out and listed** in `CARDS-THAT-FAILED.txt`, rather than failing the whole download, because by the time one fails the download has started.
- **Left for later:** the card's artwork (page 1) and labels are still event #1's design (stage 4); a settings audit trail; letting owners publish their own event (stage 5).

## After review

- A download where no card can be made now fails (the first card is made before answering) instead of returning a ZIP holding only the note. A few failed cards are still listed in `CARDS-THAT-FAILED.txt`; the manager only sees that when they open the ZIP.
- File names are limited by bytes (180) rather than letters, so long names with tone marks still extract.
- `updateEventDetails` refuses an ended event itself, and the time zone must be one the picker offers (or UTC).
- Not done: tests that call the action and routes with real sessions (the suite checks structure, as elsewhere), and a limit on how often a manager can start a full download.
