import "./no-email"; // first: nothing here may send real email
import "dotenv/config";

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";

import { hashPassword } from "better-auth/crypto";

import { upsertAdmin } from "@/lib/admin-account";
import { auth } from "@/lib/auth";
import { checkInGuest } from "@/lib/data/check-in";
import { createGuest } from "@/lib/data/guests";
import { roleIn } from "@/lib/event-access";
import type { Event } from "@/lib/generated/prisma/client";
import { approveInvitation } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";
import { atLeast, EVENT_ROLE, homeFor, isPlatformSuperAdmin, PLATFORM_ROLE } from "@/lib/roles";
import {
  createStaffAccount,
  insertStaffAccount,
  listStaffAccounts,
  resetStaffAccountPassword,
  setStaffAccountDisabled,
  StaffAccountError,
  type StaffAccountErrorCode,
} from "@/lib/staff-accounts";
import {
  parseNewAccount,
  parsePassword,
  signInUsername,
  staffUsername,
  type NewAccountInput,
} from "@/lib/validation/account";
import { createTestEvent, deleteTestEvent } from "./test-event";

// An event's staff accounts end to end against the real database and Better
// Auth: made by an owner or manager, signing in as <event>:<name>, what each role
// may do, disabling, and password resets. Accounts are named "tcu…" and removed
// afterwards, so these only run against a local database.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /^postgres(ql)?:\/\/[^@/]*@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

const EVENT_SLUG = "test-staff-accounts";
let event: Event;

/** The platform's own super admin: a plain username, no event. */
const PLATFORM = { username: "tcu_platform", password: "platform password 1" };
const OWNER = { username: "tcu_owner", password: "owner password 1" };
const PASSWORD = "door password 1";
const HOST_ID = "test-checkin-users";

const createCheckInUser = (headers: Headers, input: NewAccountInput) =>
  createStaffAccount(headers, event, input, EVENT_ROLE.CHECK_IN);
const createManagerUser = (headers: Headers, input: NewAccountInput) =>
  createStaffAccount(headers, event, input, EVENT_ROLE.MANAGER);
const setDisabled = (headers: Headers, id: string, disabled: boolean) =>
  setStaffAccountDisabled(headers, event, id, disabled);
const resetPassword = (headers: Headers, id: string, password: string) =>
  resetStaffAccountPassword(headers, event, id, password);
const listCheckInUsers = () => listStaffAccounts(event.id, EVENT_ROLE.CHECK_IN);
const listManagerUsers = () => listStaffAccounts(event.id, "managers");

type SignIn = { ok: true; headers: Headers; userId: string } | { ok: false; status: unknown; code?: string };

/** Signs in through Better Auth, as the login page does, and returns request headers carrying that session. */
async function signIn(username: string, password: string): Promise<SignIn> {
  try {
    const { headers, response } = await auth.api.signInUsername({ body: { username, password }, returnHeaders: true });
    const cookie = headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
    return { ok: true, headers: new Headers({ cookie }), userId: response!.user.id };
  } catch (error) {
    const e = error as { status?: unknown; body?: { code?: string } };
    return { ok: false, status: e.status, code: e.body?.code };
  }
}
/** Signs in a staff account of the test event, by the name it was made with. */
const signInStaff = (name: string, password: string) => signIn(signInUsername(EVENT_SLUG, name), password);
async function staffSignedIn(name: string, password: string) {
  const result = await signInStaff(name, password);
  assert.ok(result.ok, `${name} signs in`);
  return result.headers;
}
async function platformSignedIn() {
  const result = await signIn(PLATFORM.username, PLATFORM.password);
  assert.ok(result.ok, "the platform admin signs in");
  return result.headers;
}
const sessionOf = (headers: Headers) => auth.api.getSession({ headers });
const roleOf = async (headers: Headers) => roleIn((await sessionOf(headers))!.user, event.id);

async function rejectsWith(code: StaffAccountErrorCode, promise: Promise<unknown>) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof StaffAccountError, `expected StaffAccountError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

const storedName = (name: string) => staffUsername(EVENT_SLUG, name);
const usersNamed = (name: string) => prisma.user.count({ where: { username: storedName(name) } });

describe("an event's staff accounts", { skip: !isLocal && "DATABASE_URL is not a local database" }, () => {
  let owner: Headers;
  let ownerId: string;

  // Staff go with the event; only the platform's own accounts (plain names) are cleaned here.
  const cleanPlatform = () => prisma.user.deleteMany({ where: { username: { startsWith: "tcu_" }, ownerEventId: null } });

  before(async () => {
    await cleanPlatform();
    event = await createTestEvent(EVENT_SLUG);
    await prisma.host.create({
      data: {
        id: HOST_ID,
        eventId: event.id,
        slug: HOST_ID,
        name: "Door Family",
        capacity: 10,
        tables: { create: [{ number: 9601, capacity: 10 }] },
      },
    });
  });
  beforeEach(async () => {
    mock.method(console, "error", () => {});
    mock.method(console, "info", () => {});
    await upsertAdmin(prisma, PLATFORM);
    // An event's first owner is made directly: only a platform super admin can make one (no app flow yet).
    ownerId = await insertStaffAccount(prisma, event, OWNER, EVENT_ROLE.OWNER);
    owner = await staffSignedIn(OWNER.username, OWNER.password);
  });
  afterEach(async () => {
    mock.restoreAll();
    await prisma.guest.deleteMany({ where: { eventId: event.id } });
    await prisma.eventMember.deleteMany({ where: { eventId: event.id } });
    await prisma.user.deleteMany({ where: { ownerEventId: event.id } });
    await cleanPlatform();
  });
  after(async () => {
    await cleanPlatform();
    await deleteTestEvent(EVENT_SLUG);
    await prisma.$disconnect();
  });

  describe("an owner making one", () => {
    it("creates a check-in account that signs in as <event>:<name>, with no email needed", async () => {
      const made = await createCheckInUser(owner, { username: "TCU_Door1", password: PASSWORD });
      assert.deepEqual(Object.keys(made).sort(), [
        "createdAt",
        "disabled",
        "id",
        "managed",
        "role",
        "updatedAt",
        "username",
      ]);
      assert.equal(made.username, "TCU_Door1", "shown without its event");
      assert.equal(made.role, EVENT_ROLE.CHECK_IN);
      assert.equal(made.disabled, false);
      assert.equal(made.managed, true);

      const row = await prisma.user.findUniqueOrThrow({
        where: { id: made.id },
        include: { accounts: true, memberships: true },
      });
      assert.equal(row.role, PLATFORM_ROLE.USER, "no platform powers");
      assert.equal(row.username, "test-staff-accounts:tcu_door1", "stored lowercased, with its event");
      assert.equal(row.displayUsername, "TCU_Door1");
      assert.equal(row.email, "tcu_door1@test-staff-accounts.staff.invalid", "a placeholder that names the event too");
      assert.equal(row.ownerEventId, event.id);
      assert.deepEqual(
        row.memberships.map((m) => [m.eventId, m.role]),
        [[event.id, EVENT_ROLE.CHECK_IN]],
      );
      assert.equal(row.banned, false);
      assert.equal(row.accounts.length, 1);
      assert.equal(row.accounts[0].providerId, "credential");
      assert.ok(row.accounts[0].password && !row.accounts[0].password.includes(PASSWORD), "only a hash is stored");

      const login = await signIn("test-staff-accounts:tcu_door1", PASSWORD);
      assert.ok(login.ok);
      const session = (await sessionOf(login.headers))!;
      assert.equal(session.user.role, PLATFORM_ROLE.USER);
      assert.equal(await roleIn(session.user, event.id), EVENT_ROLE.CHECK_IN);
    });

    it("signs in with any capitalisation of the event and name, but not with the name alone", async () => {
      await createCheckInUser(owner, { username: "tcu_case", password: PASSWORD });
      assert.ok((await signIn("TEST-Staff-Accounts:TCU_Case", PASSWORD)).ok);
      const bare = await signIn("tcu_case", PASSWORD);
      assert.ok(!bare.ok, "an event's staff always sign in with their event");
    });

    it("lists check-in accounts with their status, never a password, and never a manager", async () => {
      await createCheckInUser(owner, { username: "tcu_list_b", password: PASSWORD });
      const a = await createCheckInUser(owner, { username: "tcu_list_a", password: PASSWORD });
      await setDisabled(owner, a.id, true);

      const listed = await listCheckInUsers();
      assert.deepEqual(
        listed.map((u) => [u.username, u.disabled]),
        [
          ["tcu_list_b", false],
          ["tcu_list_a", true],
        ],
        "active first",
      );
      for (const user of listed) {
        assert.ok(!("password" in user) && !("email" in user) && user.role === EVENT_ROLE.CHECK_IN);
      }
      assert.ok(!listed.some((u) => u.username === OWNER.username), "the owner isn't in the list");
    });

    it("refuses a username that is taken in the event, by any account, in any case", async () => {
      await createCheckInUser(owner, { username: "tcu_taken", password: PASSWORD });
      await rejectsWith("USERNAME_TAKEN", createCheckInUser(owner, { username: "TCU_TAKEN", password: PASSWORD }));
      await rejectsWith("USERNAME_TAKEN", createCheckInUser(owner, { username: OWNER.username, password: PASSWORD }));
      assert.equal(await usersNamed("tcu_taken"), 1);
    });

    it("gives only one of two simultaneous requests for the same username", async () => {
      const results = await Promise.allSettled([
        createCheckInUser(owner, { username: "tcu_race", password: PASSWORD }),
        createCheckInUser(owner, { username: "tcu_race", password: PASSWORD }),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.ok(failed.reason instanceof StaffAccountError && failed.reason.code === "USERNAME_TAKEN");
      assert.equal(await usersNamed("tcu_race"), 1);
    });

    it("validates usernames and passwords the same way in the form and on the server", () => {
      assert.ok(parseNewAccount({ username: " Door.Staff_2 ", password: "12345678" }).success);
      const bad = parseNewAccount({ username: "a b", password: "short" });
      assert.ok(!bad.success && bad.fieldErrors.username && bad.fieldErrors.password);
      // A colon is how the event is told apart from the name, so a name can't have one.
      for (const username of ["ab", "x".repeat(31), "bad!", "tést", "", "has space", "other:door", ":door"]) {
        assert.equal(parseNewAccount({ username, password: PASSWORD }).success, false, JSON.stringify(username));
      }
      assert.equal(parseNewAccount({ username: "fine", password: 42 }).success, false);
      assert.equal(parsePassword("x".repeat(7)).success, false);
      assert.equal(parsePassword("x".repeat(129)).success, false);
      assert.equal(parsePassword("x".repeat(8)).success, true);
    });
  });

  describe("what a check-in account may not do", () => {
    let door: Headers;
    let doorId: string;
    beforeEach(async () => {
      doorId = (await createCheckInUser(owner, { username: "tcu_door", password: PASSWORD })).id;
      door = await staffSignedIn("tcu_door", PASSWORD);
    });

    it("has no manager rights by role", async () => {
      const role = await roleOf(door);
      assert.equal(role, EVENT_ROLE.CHECK_IN);
      assert.equal(atLeast(role, EVENT_ROLE.MANAGER), false);
      assert.equal(atLeast(role, EVENT_ROLE.CHECK_IN), true);
      assert.equal(homeFor(role, EVENT_SLUG), "/check-in/event/test-staff-accounts");
      assert.equal(isPlatformSuperAdmin((await sessionOf(door))!.user), false);
    });

    it("can't make accounts, admins or otherwise, here or through Better Auth", async () => {
      await rejectsWith("FORBIDDEN", createCheckInUser(door, { username: "tcu_sneaky", password: PASSWORD }));
      await assert.rejects(
        auth.api.createUser({
          headers: door,
          body: { email: "x@check-in.invalid", name: "x", password: PASSWORD, role: PLATFORM_ROLE.SUPER_ADMIN },
        }),
      );
      assert.equal(await usersNamed("tcu_sneaky"), 0);
    });

    it("can't change its own role, or anyone's", async () => {
      await assert.rejects(auth.api.setRole({ headers: door, body: { userId: doorId, role: PLATFORM_ROLE.SUPER_ADMIN } }));
      await assert.rejects(
        auth.api.adminUpdateUser({ headers: door, body: { userId: doorId, data: { role: PLATFORM_ROLE.SUPER_ADMIN } } }),
      );
      const row = await prisma.user.findUniqueOrThrow({ where: { id: doorId } });
      assert.equal(row.role, PLATFORM_ROLE.USER);
    });

    it("can't disable, re-enable or reset the password of any account, itself included", async () => {
      const other = await createCheckInUser(owner, { username: "tcu_other", password: PASSWORD });
      await rejectsWith("FORBIDDEN", setDisabled(door, other.id, true));
      await rejectsWith("FORBIDDEN", resetPassword(door, other.id, "a new password"));
      await rejectsWith("FORBIDDEN", resetPassword(door, doorId, "a new password"));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).banned, false);
      assert.ok((await signInStaff("tcu_other", PASSWORD)).ok, "the other account's password is unchanged");
    });

    it("can check a guest in, and is recorded as the one who did", async () => {
      const guest = (
        await approveInvitation(
          event.id,
          (await createGuest(event.id, { name: "Door Guest", email: "door@tcu.invalid", invitedBy: HOST_ID })).id,
          async () => ({ id: "x" }),
        )
      ).guest;
      const session = (await sessionOf(door))!;
      const result = await checkInGuest(event.id, guest.checkInToken!, session.user.id);
      assert.equal(result.outcome, "checked-in");
      assert.ok("guest" in result);
      assert.equal(result.guest.checkedInBy, "tcu_door", "shown by name, without the event");
      assert.equal((await prisma.guest.findUniqueOrThrow({ where: { id: guest.id } })).checkedInBy, doorId);
    });
  });

  describe("disabling", () => {
    it("stops sign-in and ends the sessions it already had", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_off", password: PASSWORD });
      const phone = await staffSignedIn("tcu_off", PASSWORD);
      assert.ok(await sessionOf(phone));

      const disabled = await setDisabled(owner, made.id, true);
      assert.equal(disabled.disabled, true);

      assert.equal(await sessionOf(phone), null, "the phone that was signed in is signed out");
      assert.equal(await prisma.session.count({ where: { userId: made.id } }), 0);
      const attempt = await signInStaff("tcu_off", PASSWORD);
      assert.ok(!attempt.ok);
      assert.equal(attempt.code, "BANNED_USER");
    });

    it("leaves a disabled account with no role in the event, should a session ever survive", async () => {
      const made = await createManagerUser(owner, { username: "tcu_ghost", password: PASSWORD });
      const ghost = await staffSignedIn("tcu_ghost", PASSWORD);
      const user = (await sessionOf(ghost))!.user;
      assert.equal(await roleIn(user, event.id), EVENT_ROLE.MANAGER);
      assert.equal(await roleIn({ ...user, banned: true }, event.id), null);
      assert.equal(await roleIn({ id: made.id, role: PLATFORM_ROLE.SUPER_ADMIN, banned: true }, event.id), null);
    });

    it("can be undone: the account signs in again with the same password", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_back", password: PASSWORD });
      await setDisabled(owner, made.id, true);
      const enabled = await setDisabled(owner, made.id, false);
      assert.equal(enabled.disabled, false);
      assert.ok((await signInStaff("tcu_back", PASSWORD)).ok);
    });

    it("never lets anyone change an owner, whoever asks, nor an account that doesn't exist", async () => {
      await createManagerUser(owner, { username: "tcu_other_boss", password: PASSWORD });
      const manager = await staffSignedIn("tcu_other_boss", PASSWORD);
      const platform = await platformSignedIn();
      for (const who of [manager, owner, platform]) {
        await rejectsWith("PROTECTED", setDisabled(who, ownerId, true));
        await rejectsWith("PROTECTED", resetPassword(who, ownerId, "a new password"));
      }
      await rejectsWith("NOT_FOUND", setDisabled(owner, "no-such-user", true));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: ownerId } })).banned, false);
      assert.ok((await signInStaff(OWNER.username, OWNER.password)).ok, "the owner's password is unchanged");
      const listed = (await listManagerUsers()).find((a) => a.id === ownerId);
      assert.equal(listed?.role, EVENT_ROLE.OWNER);
    });

    it("can't reach the platform's own admin, which belongs to no event", async () => {
      const platformId = (await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } })).id;
      for (const who of [owner, await platformSignedIn()]) {
        await rejectsWith("NOT_FOUND", setDisabled(who, platformId, true));
        await rejectsWith("NOT_FOUND", resetPassword(who, platformId, "a new password"));
      }
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: platformId } })).banned, false);
      assert.ok((await signIn(PLATFORM.username, PLATFORM.password)).ok, "its password is unchanged");
    });

    it("never lets a manager disable or reset their own account", async () => {
      const made = await createManagerUser(owner, { username: "tcu_self", password: PASSWORD });
      const self = await staffSignedIn("tcu_self", PASSWORD);
      await rejectsWith("PROTECTED", setDisabled(self, made.id, true));
      await rejectsWith("PROTECTED", resetPassword(self, made.id, "a new password"));
      assert.ok(await sessionOf(self), "still signed in");
    });

    it("lets only an owner change a manager; any manager still manages check-in users", async () => {
      const target = await createManagerUser(owner, { username: "tcu_target_admin", password: PASSWORD });
      await createManagerUser(owner, { username: "tcu_plain_admin", password: PASSWORD });
      const plain = await staffSignedIn("tcu_plain_admin", PASSWORD);
      await rejectsWith("FORBIDDEN", setDisabled(plain, target.id, true));
      await rejectsWith("FORBIDDEN", resetPassword(plain, target.id, "a new password"));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).banned, false);

      const door = await createCheckInUser(plain, { username: "tcu_plains_door", password: PASSWORD });
      assert.equal((await setDisabled(plain, door.id, true)).disabled, true);
      await resetPassword(plain, door.id, "another door password");
    });
  });

  describe("password reset", () => {
    it("replaces the password and signs the account out everywhere", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_reset", password: PASSWORD });
      const phone = await staffSignedIn("tcu_reset", PASSWORD);

      await resetPassword(owner, made.id, "a brand new one");
      assert.equal(await sessionOf(phone), null, "signed out");
      assert.equal((await signInStaff("tcu_reset", PASSWORD)).ok, false, "the old password no longer works");
      assert.ok((await signInStaff("tcu_reset", "a brand new one")).ok);
    });

    it("is refused for a password that is too short", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_short", password: PASSWORD });
      await rejectsWith("INVALID", resetPassword(owner, made.id, "short"));
      assert.ok((await signInStaff("tcu_short", PASSWORD)).ok, "the old password still works");
    });
  });

  describe("an owner making a manager", () => {
    it("creates a manager who signs in as <event>:<name> and has every manager right, but no owner right", async () => {
      const made = await createManagerUser(owner, { username: "TCU_Boss2", password: PASSWORD });
      assert.equal(made.role, EVENT_ROLE.MANAGER);
      assert.equal(made.username, "TCU_Boss2");

      const row = await prisma.user.findUniqueOrThrow({
        where: { id: made.id },
        include: { accounts: true, memberships: true },
      });
      assert.equal(row.role, PLATFORM_ROLE.USER, "an event manager has no platform powers");
      assert.equal(row.username, "test-staff-accounts:tcu_boss2");
      assert.deepEqual(row.memberships.map((m) => m.role), [EVENT_ROLE.MANAGER]);
      assert.equal(row.banned, false);
      assert.ok(row.accounts[0].password && !row.accounts[0].password.includes(PASSWORD), "only a hash is stored");

      const boss2 = await staffSignedIn("tcu_boss2", PASSWORD);
      const role = await roleOf(boss2);
      assert.equal(atLeast(role, EVENT_ROLE.MANAGER), true);
      assert.equal(atLeast(role, EVENT_ROLE.OWNER), false);
      assert.equal(homeFor(role, EVENT_SLUG), "/manage/test-staff-accounts");
      assert.equal(isPlatformSuperAdmin((await sessionOf(boss2))!.user), false);
      // It can make check-in accounts, but not managers: only an owner can.
      await createCheckInUser(boss2, { username: "tcu_by_boss2", password: PASSWORD });
      await rejectsWith("FORBIDDEN", createManagerUser(boss2, { username: "tcu_boss3", password: PASSWORD }));
      assert.equal(await usersNamed("tcu_boss3"), 0);
    });

    it("lists owners first, then managers oldest first, and never check-in accounts", async () => {
      await createManagerUser(owner, { username: "tcu_listed_admin", password: PASSWORD });
      await createCheckInUser(owner, { username: "tcu_listed_door", password: PASSWORD });
      const managers = await listManagerUsers();
      assert.deepEqual(
        managers.map((a) => [a.username, a.role]),
        [
          [OWNER.username, EVENT_ROLE.OWNER],
          ["tcu_listed_admin", EVENT_ROLE.MANAGER],
        ],
      );
      for (const a of managers) assert.ok(!("password" in a) && !("email" in a));
      assert.ok(!(await listCheckInUsers()).some((u) => u.username === "tcu_listed_admin"));
    });

    it("refuses a username any account of the event already has, in any case, and keeps its role", async () => {
      await createCheckInUser(owner, { username: "tcu_shared", password: PASSWORD });
      await rejectsWith("USERNAME_TAKEN", createManagerUser(owner, { username: "TCU_SHARED", password: PASSWORD }));
      await rejectsWith("USERNAME_TAKEN", createManagerUser(owner, { username: OWNER.username, password: PASSWORD }));
      const row = await prisma.user.findUniqueOrThrow({
        where: { username: storedName("tcu_shared") },
        include: { memberships: true },
      });
      assert.deepEqual(row.memberships.map((m) => m.role), [EVENT_ROLE.CHECK_IN], "not turned into a manager");
    });

    it("can't be done by a check-in account", async () => {
      await createCheckInUser(owner, { username: "tcu_door_x", password: PASSWORD });
      const door = await staffSignedIn("tcu_door_x", PASSWORD);
      await rejectsWith("FORBIDDEN", createManagerUser(door, { username: "tcu_wannabe", password: PASSWORD }));
      assert.equal(await usersNamed("tcu_wannabe"), 0);
    });

    it("can't be done by a disabled manager's old session", async () => {
      const made = await createManagerUser(owner, { username: "tcu_gone", password: PASSWORD });
      const gone = await staffSignedIn("tcu_gone", PASSWORD);
      await prisma.user.update({ where: { id: made.id }, data: { banned: true } });
      // Even with the session still there, a disabled account has no role.
      await rejectsWith("FORBIDDEN", createManagerUser(gone, { username: "tcu_after", password: PASSWORD }));
      await prisma.session.deleteMany({ where: { userId: made.id } });
      await rejectsWith("FORBIDDEN", createManagerUser(gone, { username: "tcu_after", password: PASSWORD }));
      assert.equal(await usersNamed("tcu_after"), 0);
    });

    it("lets an owner disable, re-enable and reset a manager, who loses manager rights while disabled", async () => {
      const made = await createManagerUser(owner, { username: "tcu_managed", password: PASSWORD });
      const laptop = await staffSignedIn("tcu_managed", PASSWORD);
      assert.equal(await roleOf(laptop), EVENT_ROLE.MANAGER);

      assert.equal((await setDisabled(owner, made.id, true)).disabled, true);
      assert.equal(await sessionOf(laptop), null, "signed out everywhere");
      const attempt = await signInStaff("tcu_managed", PASSWORD);
      assert.ok(!attempt.ok && attempt.code === "BANNED_USER");

      await setDisabled(owner, made.id, false);
      assert.ok((await signInStaff("tcu_managed", PASSWORD)).ok, "back in with the same password");

      const phone = await staffSignedIn("tcu_managed", PASSWORD);
      await resetPassword(owner, made.id, "a fresh manager password");
      assert.equal(await sessionOf(phone), null);
      assert.equal((await signInStaff("tcu_managed", PASSWORD)).ok, false);
      assert.ok((await signInStaff("tcu_managed", "a fresh manager password")).ok);
      const again = await staffSignedIn("tcu_managed", "a fresh manager password");
      assert.equal(await roleOf(again), EVENT_ROLE.MANAGER, "still a manager");
    });

    it("can't be done to a manager by a check-in account", async () => {
      const made = await createManagerUser(owner, { username: "tcu_target", password: PASSWORD });
      await createCheckInUser(owner, { username: "tcu_door_y", password: PASSWORD });
      const door = await staffSignedIn("tcu_door_y", PASSWORD);
      await rejectsWith("FORBIDDEN", setDisabled(door, made.id, true));
      await rejectsWith("FORBIDDEN", resetPassword(door, made.id, "a new password"));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: made.id } })).banned, false);
    });

    it("validates username and password the same way as for a check-in account", async () => {
      await rejectsWith("INVALID", createManagerUser(owner, { username: "tcu_short_pw", password: "short" }));
      await rejectsWith("INVALID", createCheckInUser(owner, { username: "tcu_short_pw", password: "short" }));
      await rejectsWith("INVALID", createManagerUser(owner, { username: "no spaces allowed", password: PASSWORD }));
      await rejectsWith("INVALID", createManagerUser(owner, { username: "other:door", password: PASSWORD }));
      assert.equal(await usersNamed("tcu_short_pw"), 0);
    });
  });

  describe("the platform super admin", () => {
    it("is made by the seed with a plain username, acts as an owner here, and belongs to no event", async () => {
      const platform = await platformSignedIn();
      const session = (await sessionOf(platform))!;
      assert.equal(session.user.role, PLATFORM_ROLE.SUPER_ADMIN);
      assert.equal(isPlatformSuperAdmin(session.user), true);
      assert.equal(await roleIn(session.user, event.id), EVENT_ROLE.OWNER);
      assert.equal(homeFor(EVENT_ROLE.OWNER, EVENT_SLUG), "/manage/test-staff-accounts");

      const row = await prisma.user.findUniqueOrThrow({
        where: { id: session.user.id },
        include: { memberships: true },
      });
      assert.equal(row.username, PLATFORM.username, "no event in its name");
      assert.equal(row.ownerEventId, null);
      assert.equal(row.memberships.length, 0, "and no membership: it needs none");
    });

    it("can make and manage an event's managers and check-in accounts", async () => {
      const platform = await platformSignedIn();
      const manager = await createManagerUser(platform, { username: "tcu_by_platform", password: PASSWORD });
      const door = await createCheckInUser(platform, { username: "tcu_door_by_platform", password: PASSWORD });
      assert.equal((await setDisabled(platform, manager.id, true)).disabled, true);
      await resetPassword(platform, door.id, "another door password");
      assert.ok((await signInStaff("tcu_door_by_platform", "another door password")).ok);
    });

    it("is re-enabled by the seed when run again, since the app can't", async () => {
      await prisma.user.update({ where: { username: PLATFORM.username }, data: { banned: true, banReason: "x" } });
      assert.deepEqual(await upsertAdmin(prisma, PLATFORM), ["re-enabled"]);
      const row = await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } });
      assert.equal(row.banned, false);
      assert.equal(row.banReason, null);
      assert.ok((await signIn(PLATFORM.username, PLATFORM.password)).ok);
      assert.equal(await upsertAdmin(prisma, PLATFORM), "unchanged");
    });

    it("is made by the seed from an ordinary platform account, and there can be more than one", async () => {
      const make = async (username: string, banned: boolean) =>
        prisma.user.create({
          data: {
            id: `test-${username}`,
            name: username,
            email: `${username}@platform-test.invalid`,
            username,
            role: PLATFORM_ROLE.USER,
            banned,
            accounts: {
              create: { id: `test-acct-${username}`, accountId: `test-${username}`, providerId: "credential", password: await hashPassword(PASSWORD) },
            },
          },
        });
      const plain = await make("tcu_promote_me", false);
      assert.deepEqual(await upsertAdmin(prisma, { username: "tcu_promote_me", password: PASSWORD }), ["promoted"]);
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: plain.id } })).role, PLATFORM_ROLE.SUPER_ADMIN);
      assert.equal(
        (await prisma.user.findUniqueOrThrow({ where: { username: PLATFORM.username } })).role,
        PLATFORM_ROLE.SUPER_ADMIN,
        "the first super admin is still one",
      );
      // Disabled, promoted, with a new password: every change is reported.
      await make("tcu_promote_two", true);
      assert.deepEqual(await upsertAdmin(prisma, { username: "tcu_promote_two", password: "another password 9" }), [
        "promoted",
        "re-enabled",
        "password-changed",
      ]);
    });

    it("never touches an event's staff account that has the same name: that is a different account", async () => {
      await createCheckInUser(owner, { username: "tcu_samename", password: PASSWORD });
      assert.deepEqual(await upsertAdmin(prisma, { username: "tcu_samename", password: "whatever password" }), ["created"]);
      const staff = await prisma.user.findUniqueOrThrow({ where: { username: storedName("tcu_samename") } });
      assert.equal(staff.role, PLATFORM_ROLE.USER);
      assert.equal(staff.ownerEventId, event.id);
      const platform = await prisma.user.findUniqueOrThrow({ where: { username: "tcu_samename" } });
      assert.equal(platform.role, PLATFORM_ROLE.SUPER_ADMIN);
      assert.equal(platform.ownerEventId, null);
    });
  });

  describe("the database", () => {
    it("only has the two platform roles: it refuses an event role or anything else", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_role", password: PASSWORD });
      for (const role of ["superuser", "manager", "check_in", "OWNER"]) {
        await assert.rejects(prisma.user.update({ where: { id: made.id }, data: { role } }), role);
      }
    });

    it("never lets an event's staff be a platform super admin, or a staff name lack its event", async () => {
      const made = await createCheckInUser(owner, { username: "tcu_stays_staff", password: PASSWORD });
      await assert.rejects(prisma.user.update({ where: { id: made.id }, data: { role: PLATFORM_ROLE.SUPER_ADMIN } }));
      await assert.rejects(prisma.user.update({ where: { id: made.id }, data: { username: "tcu_stays_staff" } }));
      await assert.rejects(prisma.user.update({ where: { id: made.id }, data: { ownerEventId: null } }));
    });
  });
});
