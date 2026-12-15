import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// Server actions are public POST endpoints, so who may call them is decided by
// the code inside them. These can't run an action without a real request and
// session, so they guard the structure instead: nothing in the manager actions
// can run, and no email can be sent, before the session has been checked.

const actions = readFileSync("lib/actions/guests.ts", "utf8");

/** The body of an exported function, up to the next top-level declaration. */
function bodyOf(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = source.slice(start + 1).search(/\n(?:export |async function |function |\/\*\*)/);
  return source.slice(start, next < 0 ? undefined : start + 1 + next);
}

describe("who can use the manager actions", () => {
  const names = [...actions.matchAll(/export async function (\w+Action)\(/g)].map((m) => m[1]);

  it("finds the manager actions, including resend and approve", () => {
    assert.ok(names.includes("resendAccessCardAction"));
    assert.ok(names.includes("approveGuestAction"));
    assert.ok(names.includes("changeGuestTableAction"));
    assert.ok(names.includes("createGuestAction"));
    assert.ok(names.includes("updateGuestAction"));
    assert.ok(names.length >= 8, names.join(", "));
  });

  it("makes every manager action take the event's address and check for a manager of it before doing anything", () => {
    for (const name of names) {
      const body = bodyOf(actions, name);
      assert.match(body.slice(0, body.indexOf("{")), /\bslug: string/, `${name} is given the event's address first`);
      const check = body.search(/\bgate\(slug\)|\brun\(slug/);
      assert.ok(check >= 0, `${name} checks access to the event (directly or through run())`);
      // Nothing that reads, writes or sends comes before the check.
      // (Pure checks such as validating an input are fine; reading, writing or awaiting anything is not.)
      const before = body.slice(body.indexOf("{"), check);
      assert.doesNotMatch(before, /await\s+[A-Za-z]/, `${name} awaits nothing before its check`);
    }
  });

  it("has the gate ask for a manager of the event, and for an event that can still be changed", () => {
    const gate = bodyOf(actions, "gate");
    assert.match(gate, /requireEventWrite\(typeof slug === "string" \? slug : "", EVENT_ROLE\.MANAGER\)/);
    assert.match(gate, /"refused" in result/);
  });

  it("has run() check access before it validates, reads, writes or sends anything", () => {
    const run = bodyOf(actions, "run");
    const check = run.indexOf("await gate(slug)");
    assert.ok(check >= 0);
    for (const later of ["safeParse(", "settle(", "operation("]) {
      assert.ok(run.indexOf(later) > check, `${later} comes after the access check`);
    }
  });

  it("takes the event from the verified access, never from the browser's id", () => {
    // Actions are given an address only: the event's id comes from what requireEventWrite found.
    assert.doesNotMatch(actions, /eventId: string|input\??\.eventId|formData/);
    assert.doesNotMatch(actions, /getCurrentEvent/);
  });

  it("sends resend and every other card email through run(), so a signed-out caller can't trigger one", () => {
    for (const name of ["resendAccessCardAction", "approveGuestAction", "changeGuestTableAction"]) {
      assert.match(bodyOf(actions, name), /run\(slug|gate\(slug\)/, name);
    }
    // The email functions are only reachable from here and from the flows they serve.
    for (const file of ["lib/access-card.ts", "lib/email.ts"]) {
      assert.match(readFileSync(file, "utf8"), /^import "server-only";/, `${file} can't be imported by client code`);
    }
  });

  it("has the card download route check access to its event first", () => {
    const route = readFileSync("app/manage/[slug]/guests/[id]/access-card/route.ts", "utf8");
    assert.match(route, /getEventAccess\(slug, EVENT_ROLE\.MANAGER\)/);
    assert.ok(route.indexOf("getEventAccess(") < route.indexOf("createGuestAccessCard("), "access first, then the card");
    assert.match(route, /problem\(401/);
    assert.match(route, /getGuest\(access\.event\.id, id\.data\)/, "and the guest is looked up in that event");
  });

  it("keeps the whole manager area behind a manager check: the shared frame and every page's own content", () => {
    // The frame redirects anyone who isn't an active manager of the event before the page shows.
    assert.match(readFileSync("components/app/manage/manage-frame.tsx", "utf8"), /requireEventRole\(slug, EVENT_ROLE\.MANAGER\)/);
    // And each page checks again itself, since layouts don't re-run on client navigation.
    for (const file of [
      "components/app/manage/dashboard.tsx",
      "components/app/manage/support-requests.tsx",
      "components/app/manage/staff-accounts.tsx",
    ]) {
      assert.match(readFileSync(file, "utf8"), /requireEventRole\(slug, EVENT_ROLE\.MANAGER\)/, file);
    }
  });

  it("makes requireEventRole() send a signed-out visitor to sign in, others where their role belongs, and strangers to not-found", () => {
    const session = readFileSync("lib/session.ts", "utf8");
    const require = session.slice(session.indexOf("export async function requireEventRole"), session.indexOf("export async function requireEventWrite"));
    assert.match(require, /if \(!session\) redirect\(routes\.login\(\{ event: slug \}\)\);/);
    assert.match(require, /const access = await getEventAccess\(slug, min\);\s*if \(access\) return access;/);
    // Someone with no role at all in the event is "not found", exactly as a missing event is.
    assert.match(require, /const some = await getEventAccess\(slug, EVENT_ROLE\.CHECK_IN\);\s*if \(!some\) notFound\(\);/);
    assert.match(require, /redirect\(atLeast\(some\.role, EVENT_ROLE\.MANAGER\) \? routes\.manage\(slug\) : homeFor\(some\.role, slug\)\)/);
    // The role is the person's in THAT event, decided by lib/event-access.ts.
    assert.match(session, /accessFor\(session, event, min\)/);
    // A signed-out visitor is turned away before any event is looked up.
    const access = session.slice(session.indexOf("export const getEventAccess"), session.indexOf("export async function getAccessIn"));
    assert.ok(
      access.indexOf("if (!session) return null;") > 0 && access.indexOf("if (!session) return null;") < access.indexOf("findEvent(slug)"),
      "no session, no event lookup",
    );
  });

  it("refuses to change an event that has ended, however the action is reached", () => {
    const session = readFileSync("lib/session.ts", "utf8");
    const write = session.slice(session.indexOf("export async function requireEventWrite"));
    assert.match(write, /const access = await requireEventRole\(slug, min\);\s*if \(!eventAllowsWrites\(access\.event, access\.user\)\) return \{ refused: eventNotEditableReason\(access\.event\) \};/);
  });

  it("has no leftover 'current event' stand-in anywhere in the app", () => {
    for (const file of ["lib/session.ts", "lib/data/events.ts", "lib/actions/guests.ts", "lib/actions/hosts.ts", "lib/actions/check-in.ts"]) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /getCurrentEvent/, file);
    }
  });
});
