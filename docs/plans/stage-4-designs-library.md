# Stage 4: a library of card designs

**Goal:** an event picks its access card's design from a small library, instead of every event printing event #1's artwork. Event #1's card becomes design #1 and prints exactly as it does today.

**Out of scope:** organisers uploading their own artwork (stage 7, platform Admin console, if ever), pricing a design (stage 6), the guest-facing pages' look (they aren't themed per event today, and stay that way), the create-event wizard that offers the choice at creation (stage 5; until then an owner or Admin chooses in settings).

## 1. What a design is

Everything that makes one card look different from another, and nothing about the event or guest:

| Part | Today (in `config/event.ts`) | In a design |
|---|---|---|
| Template PDF | `template/access-card-template.pdf`: page 1 is the front, page 2 is the back that text is printed on | its own two-page PDF |
| Font and text colour | Noto Sans Bold, `#660033` | its own |
| Where each field goes | guest name, host name, table, venue, colour of the day, QR code, fixed labels | its own positions, sizes and widths |

A design lives in the repository, as files and one config object (`config/designs/<key>.ts` plus its PDF under `template/designs/<key>/`), **made by the platform's own people**. That keeps the earlier decision: organisers customise their details, only the Admin makes designs at first. A registry (`config/designs.ts`) lists them, with a display name, for the gallery.

## 2. What is stored

`Event.designKey` (text, not null, default `classic-floral` for every existing event). The database can't know the registry, so the value is checked in the app: an unknown key is refused on save and falls back to the default design when a card is made, so a design removed from the code can never stop cards printing.

Changing the design later changes only cards made afterwards. A card already emailed is not re-sent; a manager can resend it, or download them all again, to get the new look.

## 3. Choosing a design

In `/manage/<address>/settings`, for owners (and the Admin), a **Design** section: each design as a card with its name and a picture of the card with made-up details (made by `npm run designs:previews`), and a download of a sample with this event's real venue and colour, and a Save. The same rules as other settings: the event must be writable, and only the design key can be saved here. The sample-card download takes the design being looked at (`?design=<key>`) so an owner can see a design before choosing it.

## 4. The library to start with

1. **Classic floral**: event #1's artwork, unchanged.
2. **Plain**: a simple two-colour card with a border and no artwork, so an event whose colours don't suit the florals has an option, and so the library really is more than one design. Its artwork is made in code (`scripts/`) and the result PDF is committed.

More designs are added by the Admin the same way, with no other code change.

## 5. Order of work (micro-commits on one branch)

1. Move the card's design out of `config/event.ts` into a design object and registry; the card code reads a design; event #1's output is byte-for-byte the same layout (existing card tests stay green).
2. `Event.designKey`: schema, migration, data layer, validation.
3. The second design ("Plain"): template, config, and a test that every design in the registry passes the same checks (two pages, fonts cover the card text, QR stays clear of the text, long names and venues fit).
4. The design chooser in settings, with previews; the sample card takes `?design=`.
5. Tests, README, and this plan's "as built" notes. Then `pr-reviewer`.

## 6. Decisions to confirm

- **Designs as files in the repository** (above) versus database rows with uploaded artwork. Files are simpler and safer (no uploaded PDFs to scan, no layout editor), and enough while only the Admin makes designs.
- **Whether an event may change design once it has emailed cards** (above: yes, it only affects cards made afterwards).

## As built

- `config/designs/types.ts` (`CardDesign`), `config/designs/classic-floral.ts`, `config/designs/plain.ts` and the registry `config/designs.ts` (`DESIGNS`, `getDesign`, `isDesignKey`, `DEFAULT_DESIGN_KEY`). `config/event.ts` is gone. The card code (`lib/access-card.ts`) takes the design from `designKey`, and caches each design's template and font separately.
- `Event.designKey`, migration `20261217120000_event_design` (not null, default `classic-floral`, CHECK on the key's shape). `updateEventDesign` takes only a key from the library and never changes an ended event.
- **Plain** is the same layout as the floral card in green on cream, with its artwork drawn by `scripts/make-plain-template.mjs`. The design test suite (`tests/designs.test.ts`) runs over every registered design.
- Settings has a **Card design** section (`design-chooser.tsx`): pictures made by `npm run designs:previews` (macOS: Quick Look and `sips`) into `public/designs/`, a sample download per design (`/settings/sample-card?design=<key>`) and a **Save design** that calls `updateEventDesignAction` (owner of a writable event only).
- Both decisions in section 6 went the recommended way: designs are files, and an event can change design at any time, affecting only cards made afterwards.
- **Not done:** colour customising by owners; page 1 of a design is the same for every event (no event name on it).
- **Done in the next PR ("Feature/email follows design"):** the card email's colours were still event #1's maroon (`#660033`, in `lib/access-card.ts`'s email). They will follow the colours of the event's selected design, so a guest at a "Plain" event no longer gets a maroon email around a green card. Each design now has an `email` theme (`EmailTheme` in `config/designs/types.ts`: header, accent, page, panel, line, label and three text colours), and the email is built from the event's design. Classic floral's theme is exactly the old colours, and a test fingerprints event #1's email so it can't change by accident. A new design must give its `email` colours.
