import "server-only";

import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import { accessFromHeaders } from "@/lib/event-access";
import { Prisma, type Event, type PrismaClient } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE, PLATFORM_ROLE, type CreatableRole, type EventRole } from "@/lib/roles";
import { parseNewAccount, parsePassword, staffUsername, type NewAccountInput } from "@/lib/validation/account";

// An event's staff accounts, managed in the app. They are ordinary Better Auth
// users (a user row plus a credential account holding the password's hash),
// made by this module itself rather than through Better Auth's admin API, which
// is for the platform super admin alone: it knows nothing about events, so
// letting an event's manager use it could reach another event's accounts.
//
// A staff account belongs to one event (`users.ownerEventId`), is stored as
// "<event slug>:<name>" so two events can each have a "door1", and has one role
// in it (`event_members`):
//   - an owner (or a platform super admin) can create, disable, re-enable or
//     reset the event's managers and check-in accounts;
//   - a manager can do the same to check-in accounts only;
//   - nobody can change an owner or their own account here (an owner is made when they
//     sign up and create the event, or by a platform super admin).
// Every function takes the request's headers and the event, and works out from
// the verified session what the caller may do in that event before anything
// else. An account of another event is "not found", whoever asks.

/** What a manager sees of a staff account. Never a password or its hash. */
export type StaffAccount = {
  id: string;
  /** What people see: the name without its event. */
  username: string;
  role: EventRole;
  disabled: boolean;
  /** Made inside this event (a username account), so this app manages it. Others are listed, never changed here. */
  managed: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type StaffAccountErrorCode = "USERNAME_TAKEN" | "NOT_FOUND" | "FORBIDDEN" | "INVALID" | "PROTECTED";

export class StaffAccountError extends Error {
  name = "StaffAccountError";
  constructor(
    readonly code: StaffAccountErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const NOT_FOUND = "That account could not be found.";
const NOT_A_MANAGER = "Only a manager can manage staff accounts.";

const select = {
  id: true,
  username: true,
  displayUsername: true,
  banned: true,
  ownerEventId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

type Row = { role: EventRole; user: Prisma.UserGetPayload<{ select: typeof select }> };

function toStaffAccount({ role, user }: Row, eventId: string): StaffAccount {
  return {
    id: user.id,
    username: user.displayUsername ?? user.username ?? "",
    role,
    disabled: user.banned,
    managed: user.ownerEventId === eventId,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

const member = { role: true, user: { select } } satisfies Prisma.EventMemberSelect;

/**
 * The event's owners and managers (owners first, then the rest oldest first), or
 * its check-in accounts (active first, then by username).
 */
export async function listStaffAccounts(eventId: string, group: "managers" | typeof EVENT_ROLE.CHECK_IN): Promise<StaffAccount[]> {
  const rows = await prisma.eventMember.findMany({
    where: { eventId, role: { in: group === "managers" ? [EVENT_ROLE.OWNER, EVENT_ROLE.MANAGER] : [EVENT_ROLE.CHECK_IN] } },
    select: member,
  });
  const accounts = rows.map((row) => toStaffAccount(row, eventId));
  const byName = (a: StaffAccount, b: StaffAccount) => a.username.localeCompare(b.username);
  return accounts.sort(
    group === "managers"
      ? (a, b) =>
          Number(b.role === EVENT_ROLE.OWNER) - Number(a.role === EVENT_ROLE.OWNER) ||
          a.createdAt.getTime() - b.createdAt.getTime() ||
          byName(a, b)
      : (a, b) => Number(a.disabled) - Number(b.disabled) || byName(a, b),
  );
}

async function findAccount(eventId: string, userId: string): Promise<StaffAccount> {
  const row = await prisma.eventMember.findUnique({ where: { eventId_userId: { eventId, userId } }, select: member });
  if (!row) throw new StaffAccountError("NOT_FOUND", NOT_FOUND);
  return toStaffAccount(row, eventId);
}

/**
 * The account a manager wants to change, once it's clear they may: they are an
 * manager of this event, the account was made in this event, it isn't an owner,
 * it isn't their own, and if it's a manager, they are an owner. The acting manager
 * comes from the request's verified session, not from anything the browser says.
 */
async function findManageable(headers: Headers, event: Event, id: string) {
  const access = await accessFromHeaders(headers, event, EVENT_ROLE.MANAGER);
  if (!access) throw new StaffAccountError("FORBIDDEN", NOT_A_MANAGER);

  const row = await prisma.eventMember.findFirst({
    where: { eventId: event.id, userId: id, user: { ownerEventId: event.id } },
    select: member,
  });
  if (!row) throw new StaffAccountError("NOT_FOUND", NOT_FOUND);

  const account = toStaffAccount(row, event.id);
  if (account.role === EVENT_ROLE.OWNER) {
    throw new StaffAccountError("PROTECTED", `"${account.username}" is an owner, so it can't be changed here.`);
  }
  if (account.id === access.user.id) {
    throw new StaffAccountError("PROTECTED", "You can't change your own account here.");
  }
  if (account.role === EVENT_ROLE.MANAGER && access.role !== EVENT_ROLE.OWNER) {
    throw new StaffAccountError("FORBIDDEN", "Only an owner can change manager accounts.");
  }
  return account;
}

/** A username (or the email made from it) already in use. Anything unexpected is passed on. */
function translate(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new StaffAccountError("USERNAME_TAKEN", "That username is already taken.");
  }
  throw error;
}

type Db = Pick<PrismaClient, "user">;

/**
 * Writes a staff account of any role, with no permission checks: the one place
 * the rows are made, used by the app after it has checked the caller, and by
 * whatever makes an event's first owner. The username is `<slug>:<name>`, and
 * the placeholder email (Better Auth needs one on every account; nothing is
 * ever sent to it) carries the slug too, so two events' "door1" don't collide.
 */
export async function insertStaffAccount(
  db: Db,
  event: Pick<Event, "id" | "slug">,
  { username: typed, password }: NewAccountInput,
  role: EventRole,
): Promise<string> {
  const id = randomUUID();
  try {
    await db.user.create({
      data: {
        id,
        name: typed,
        email: `${typed.toLowerCase()}@${event.slug}.staff.invalid`,
        emailVerified: true,
        username: staffUsername(event.slug, typed),
        displayUsername: typed,
        role: PLATFORM_ROLE.USER,
        ownerEventId: event.id,
        accounts: {
          create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(password) },
        },
        memberships: { create: { eventId: event.id, role } },
      },
    });
  } catch (error) {
    translate(error);
  }
  return id;
}

/**
 * Makes an account with this role in the event. Usernames are unique within an
 * event, whatever the account's role, and compared without case.
 */
export async function createStaffAccount(
  headers: Headers,
  event: Event,
  input: NewAccountInput,
  role: CreatableRole,
): Promise<StaffAccount> {
  const access = await accessFromHeaders(headers, event, EVENT_ROLE.MANAGER);
  if (!access) throw new StaffAccountError("FORBIDDEN", NOT_A_MANAGER);
  if (role === EVENT_ROLE.MANAGER && access.role !== EVENT_ROLE.OWNER) {
    throw new StaffAccountError("FORBIDDEN", "Only an owner can add managers.");
  }
  // Checked here as well as in the server action: this is the check that counts.
  const parsed = parseNewAccount(input);
  if (!parsed.success) {
    throw new StaffAccountError(
      "INVALID",
      parsed.fieldErrors.username ?? parsed.fieldErrors.password ?? "Check the username and password.",
    );
  }
  return findAccount(event.id, await insertStaffAccount(prisma, event, parsed.data, role));
}

/**
 * Disables or re-enables an account. Disabling stops it signing in and deletes
 * every session it has, so a phone or laptop that was signed in can't do
 * anything more. A disabled account has no rights at all (lib/roles.ts) until
 * re-enabled.
 */
export async function setStaffAccountDisabled(
  headers: Headers,
  event: Event,
  id: string,
  disabled: boolean,
): Promise<StaffAccount> {
  await findManageable(headers, event, id);
  await prisma.$transaction([
    prisma.user.updateMany({
      where: { id, ownerEventId: event.id },
      data: { banned: disabled, banReason: disabled ? "Disabled by a manager" : null, banExpires: null },
    }),
    ...(disabled ? [prisma.session.deleteMany({ where: { userId: id } })] : []),
  ]);
  return findAccount(event.id, id);
}

/** Gives an account a new password, and signs it out everywhere. */
export async function resetStaffAccountPassword(
  headers: Headers,
  event: Event,
  id: string,
  password: string,
): Promise<StaffAccount> {
  const parsed = parsePassword(password);
  if (!parsed.success) throw new StaffAccountError("INVALID", parsed.error);
  await findManageable(headers, event, id);

  const hash = await hashPassword(parsed.data);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.account.updateMany({
      where: { userId: id, providerId: "credential" },
      data: { password: hash },
    });
    if (count === 0) {
      await tx.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash } });
    }
    await tx.session.deleteMany({ where: { userId: id } });
  });
  return findAccount(event.id, id);
}
