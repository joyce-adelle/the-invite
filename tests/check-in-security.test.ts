import { describe, it } from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";

import assert from "node:assert/strict";
import { checkInState } from "@/lib/check-in/check-in-state";
import path from "node:path";

// Who may see a guest at the door, and who may let one in. A request can't be
// made without a real browser session, so these guard the structure: the
// session is verified before anything about a guest is read, the manager who is
// recorded comes from that session, and the token stays out of the places it
// must not go. (The same flows were also run in a real browser.)

const read = (file: string) => readFileSync(file, "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("who can see a guest at the door", () => {
  const content = read("components/app/check-in/check-in-content.tsx");

  it("works out who may open a code's event before reading anything about the guest", () => {
    const event = content.indexOf("getEventOfCheckInToken(token)");
    const access = content.indexOf("getAccessIn(event, EVENT_ROLE.CHECK_IN)");
    const lookup = content.indexOf("getCheckInView(");
    assert.ok(event >= 0 && access > event && lookup > access, "event from the code, then the person's role in it, then the guest");
    // Whoever doesn't work at THAT event (a stranger, staff of another event, a code that is nobody's)
    // gets the one restricted page, before any guest is read.
    assert.match(content, /if \(!access\) return <RestrictedAccess/);
    assert.ok(content.indexOf("if (!access) return <RestrictedAccess") < lookup);
    // The guest is looked up in the event the code belongs to, from the verified access.
    assert.match(content, /getCheckInView\(access\.event\.id, token\)/);
    // The only thing awaited first is the route's own parameters, not anything about a guest.
    const awaited = content.slice(0, event).match(/await[^;]*/g) ?? [];
    assert.deepEqual(awaited, ["await params", "await "], "only the address itself comes before the lookups");
  });

  it("shows a visitor who isn't a manager a page that has no guest data in it, for any address", () => {
    const restricted = read("components/app/check-in/restricted-access.tsx");
    assert.match(restricted, /restricted to authorized event staff/);
    const code = restricted.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // comments aren't what is shown
    assert.doesNotMatch(code, /@\/lib\/data|getCheckInView|prisma|guest/i);
    // Only the address is used, and only to make a sign-in link when it is shaped like a real code.
    assert.match(restricted, /isCheckInToken\(token\)/);
    // It is the same page whoever it is for, apart from a hint that they are already signed in.
    assert.doesNotMatch(code, /event\./i);
  });

  it("only offers sign-in a way back to a check-in address", () => {
    const gate = read("components/app/manage/login-gate.tsx");
    assert.match(gate, /safeReturnPath\(params\.next\)/);
    // Already signed in: where they go (or the form) is decided by lib/login-redirect.ts, from their role in the event in the link.
    assert.match(gate, /afterVisitingLogin\(\{ signedIn, slug, next, role: access\?\.role \}\)/);
    assert.match(gate, /const access = signedIn && slug \? await getEventAccess\(slug, EVENT_ROLE\.CHECK_IN\) : null;/);
    assert.match(
      read("components/app/manage/login-form.tsx"),
      /callbackURL: next \?\? \(eventSlug \? routes\.manage\(eventSlug\) : routes\.manageHome\)/,
    );
  });

  it("keeps the address, which carries the secret, from being passed on in a Referer", () => {
    const page = read("app/check-in/[token]/page.tsx");
    assert.match(page, /referrer: "no-referrer"/);
    assert.match(page, /robots: \{ index: false, follow: false \}/);
  });
});

describe("who can let a guest in", () => {
  const action = read("lib/actions/check-in.ts");
  const data = read("lib/data/check-in.ts");

  it("works out the code's event and who may act in it first, and reads nothing about the guest before", () => {
    const event = action.indexOf("getEventOfCheckInToken(token)");
    const access = action.indexOf("getAccessIn(event, EVENT_ROLE.CHECK_IN)");
    const check = action.indexOf("checkInGuest(");
    assert.ok(event >= 0 && access > event && check > access);
    assert.match(action, /if \(!access\) return \{ outcome: "unauthorized" \}/);
    // A code of another event and one that is nobody's are refused alike.
    assert.match(action, /const access = event \? await getAccessIn\(event, EVENT_ROLE\.CHECK_IN\) : null;/);
    // Nobody is let in to an event that has ended.
    assert.match(action, /if \(!eventAllowsWrites\(access\.event, access\.user\)\) return \{ outcome: "error", message: eventNotEditableReason\(access\.event\) \};/);
    assert.ok(action.indexOf("eventAllowsWrites(") < check, "the event is checked before anyone is let in");
  });

  it("takes only the token from the browser: the event and the manager are the verified ones, not parameters", () => {
    assert.match(
      action,
      /export async function confirmCheckInAction\(token: string\)/,
    );
    // The guest is checked in within the event the code belongs to, by the person verified in it.
    assert.match(action, /checkInGuest\(access\.event\.id, token, access\.user\.id\)/);
    // No guest id, manager, status or time is accepted from the request.
    assert.doesNotMatch(action, /formData|adminEmail|checkedIn(At|By)\s*[:=]/);
  });

  it("makes the decision in one conditional update that needs an approved guest of this event and both fields empty", () => {
    assert.match(
      data,
      /updateMany\(\{\s*where: \{ checkInToken: token, eventId, status: GuestStatus\.APPROVED, checkedInAt: null, checkedInBy: null \},\s*data: \{ checkedInAt: new Date\(\), checkedInBy: staffId \}/,
    );
    // Both fields are set in that single statement, and nowhere else.
    assert.equal(data.match(/checkedInAt: new Date\(\)/g)?.length, 1);
  });

  it("refreshes the dashboard only when the check-in really happened, and shows a failure as one", () => {
    assert.match(
      action,
      /if \(result\.outcome === "checked-in"\) revalidatePath\(routes\.manage\(access\.event\.slug\)\)/,
    );
    assert.match(action, /outcome: "error"/);
  });

  it("doesn't write the token or the address to the logs", () => {
    for (const file of [
      "lib/actions/check-in.ts",
      "lib/data/check-in.ts",
      "lib/check-in/check-in.ts",
      "lib/access-card.ts",
    ]) {
      const logs = read(file).match(/console\.\w+\([^;]*\);/g) ?? [];
      for (const log of logs) {
        assert.doesNotMatch(log, /token|url|checkInUrl/i, `${file}: ${log}`);
      }
    }
    // A database error can quote what it was given, so only its name is logged.
    assert.match(action, /error instanceof Error \? error\.name/);
  });
});

describe("where the token must not go", () => {
  it("is never part of a guest record sent to the browser", () => {
    assert.match(read("lib/data/guests.ts"), /omit: \{ checkInToken: true \}/);
    assert.match(
      read("types/guest.ts"),
      /ListedGuest = Omit<Guest, "checkInToken">/,
    );
  });

  it("isn't referred to by any page or component: only the server code and the card use it", () => {
    for (const file of [...sourceFiles("app"), ...sourceFiles("components")]) {
      assert.doesNotMatch(read(file), /checkInToken/, file);
    }
  });

  it("is only built into an address inside the server-only modules", () => {
    for (const file of [
      "lib/check-in/check-in.ts",
      "lib/data/check-in.ts",
      "lib/access-card.ts",
    ]) {
      assert.match(
        read(file),
        /^import "server-only";/,
        `${file} can't be imported by client code`,
      );
    }
  });
});

describe("staff accounts, and who may manage them", () => {
  const actions = read("lib/actions/staff-accounts.ts");

  it("makes every account action take the event's address and check for a manager of it before anything else", () => {
    const names = [...actions.matchAll(/export async function (\w+Action)\(/g)].map((m) => m[1]);
    assert.deepEqual(names.sort(), ["createCheckInUserAction", "createManagerUserAction", "resetStaffAccountPasswordAction", "setStaffAccountDisabledAction"]);
    for (const name of names) {
      const start = actions.indexOf(`function ${name}(`);
      const body = actions.slice(start, actions.indexOf("\nexport ", start + 1) >>> 0 || undefined);
      assert.match(body.slice(0, body.indexOf("{")), /\bslug: string/, `${name} is given the event's address first`);
      // Adding a manager needs an owner; the rest a manager (lib/staff-accounts.ts narrows it further).
      const role = name === "createManagerUserAction" ? "EVENT_ROLE.OWNER" : "EVENT_ROLE.MANAGER";
      const required = `await gate(slug, ${role})`;
      const check = body.indexOf(required);
      assert.ok(check > 0, `${name} checks ${required}`);
      assert.doesNotMatch(body.slice(body.indexOf("{"), check), /await\s+[A-Za-z]/, `${name} awaits nothing first`);
    }
    // The gate also refuses an event that can't be changed.
    assert.match(actions, /requireEventWrite\(typeof slug === "string" \? slug : "", min\)/);
  });

  it("hands the acting manager's own headers and the event to the library, which checks their role in it again", () => {
    for (const call of [
      "createStaffAccount(await headers(), event,",
      "setStaffAccountDisabled(await headers(), event,",
      "resetStaffAccountPassword(await headers(), event,",
    ]) {
      assert.ok(actions.includes(call), call);
    }
    // The event comes from the manager's verified access, never from the browser.
    assert.match(actions, /const \{ event \} = checked;/);
    // The role of a new account is fixed by which action was called, never sent by the browser.
    assert.match(actions, /createCheckInUserAction[\s\S]*?return create\(checked\.event, EVENT_ROLE\.CHECK_IN, input\)/);
    assert.match(actions, /createManagerUserAction[\s\S]*?return create\(checked\.event, EVENT_ROLE\.MANAGER, input\)/);

    const lib = read("lib/staff-accounts.ts");
    // An event's staff are never managed through Better Auth's admin API: it knows nothing about events.
    assert.doesNotMatch(lib, /auth\.api\.(createUser|banUser|unbanUser|setUserPassword|revokeUserSessions|setRole|removeUser)/);
    // Every change goes through one guard: a manager of this event, an account made in this event,
    // never an owner or themselves, and a manager only by an owner.
    assert.equal(lib.match(/await findManageable\(headers, event, id\)/g)?.length, 2, "both disabling and resetting use it");
    const guard = lib.slice(lib.indexOf("async function findManageable"), lib.indexOf("/** A username (or the email"));
    assert.match(guard, /accessFromHeaders\(headers, event, EVENT_ROLE\.MANAGER\)/);
    assert.match(guard, /where: \{ eventId: event\.id, userId: id, user: \{ ownerEventId: event\.id \} \}/);
    assert.match(guard, /if \(account\.role === EVENT_ROLE\.OWNER\)/);
    assert.match(guard, /if \(account\.id === access\.user\.id\)/);
    assert.match(guard, /if \(account\.role === EVENT_ROLE\.MANAGER && access\.role !== EVENT_ROLE\.OWNER\)/);
    // And making a manager is checked in the library too, not only in the action.
    assert.match(lib, /if \(role === EVENT_ROLE\.MANAGER && access\.role !== EVENT_ROLE\.OWNER\) \{\s*throw new StaffAccountError\("FORBIDDEN"/);
    // Writes are limited to the event's own accounts.
    assert.match(lib, /updateMany\(\{\s*where: \{ id, ownerEventId: event\.id \}/);
  });

  it("keeps Better Auth's own admin endpoints unreachable over HTTP", () => {
    const route = read("app/api/auth/[...all]/route.ts");
    assert.match(route, /new Set\(\["\/api\/auth\/sign-in\/username", "\/api\/auth\/sign-out"\]\)/);
  });

  it("gives Better Auth's admin API to the platform super admin alone, and refuses a disabled account everywhere", () => {
    const authConfig = read("lib/auth.ts");
    assert.match(authConfig, /\[PLATFORM_ROLE\.USER\]: ac\.newRole\(\{ user: \[\], session: \[\] \}\)/);
    assert.match(authConfig, /adminRoles: \[PLATFORM_ROLE\.SUPER_ADMIN\]/);
    assert.match(authConfig, /defaultRole: PLATFORM_ROLE\.USER/);
    assert.match(read("lib/roles.ts"), /const isActive = \(user: AccessUser\) => user\.banned !== true;/);
    // A disabled account has no role in any event.
    assert.match(read("lib/event-access.ts"), /if \(user\.banned === true\) return null;/);
  });

  it("only shows a check-in account the check-in pages: its home needs the check-in permission", () => {
    assert.match(read("components/app/check-in/check-in-home.tsx"), /requireEventRole\(slug, EVENT_ROLE\.CHECK_IN\)/);
    const home = read("components/app/check-in/check-in-home.tsx");
    assert.doesNotMatch(home, /@\/lib\/data|prisma|getCheckInView/, "it reads no guest data at all");
  });
});

describe("what the check-in page offers", () => {
  const at = new Date();

  it("offers the button for an approved guest who hasn't come in, and only then", () => {
    assert.deepEqual(checkInState({ status: "APPROVED", checkedInAt: null }), {
      kind: "ready",
    });
    assert.deepEqual(checkInState({ status: "APPROVED", checkedInAt: at }), {
      kind: "checked-in",
    });
  });

  it("gives the reason an invitation can't be used, for pending, rejected and cancelled", () => {
    const reasons = (["PENDING", "REJECTED", "CANCELLED"] as const).map(
      (status) => {
        const state = checkInState({ status, checkedInAt: null });
        assert.equal(state.kind, "not-eligible");
        return state.kind === "not-eligible" ? state.reason : "";
      },
    );
    assert.match(reasons[0], /pending/i);
    assert.match(reasons[1], /rejected/i);
    assert.match(reasons[2], /cancelled/i);
    assert.equal(new Set(reasons).size, 3);
  });

  it("still refuses a cancelled guest who had checked in", () => {
    assert.equal(
      checkInState({ status: "CANCELLED", checkedInAt: at }).kind,
      "not-eligible",
    );
  });

  it("only celebrates a check-in that the server confirmed", () => {
    const panel = read("components/app/check-in/check-in-panel.tsx");
    // "Checked in" success appears from the server's answer, never from the click.
    assert.equal(panel.match(/setNotice\(\{ kind: "success" \}\)/g)?.length, 1);
    const success = panel.indexOf('setNotice({ kind: "success" })');
    const branch = panel.lastIndexOf('case "checked-in":', success);
    assert.ok(
      branch > 0 && success - branch < 120,
      "the success notice is only set in the checked-in case",
    );
    // A thrown failure and an error answer both say it was not recorded.
    assert.match(panel, /the check-in was not recorded/);
    assert.match(panel, /Nothing was changed/);
  });
});
