import "server-only";

import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import { getEventBySlug } from "@/lib/data/events";
import { sendEmail, type EmailClient } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { EVENT_ROLE } from "@/lib/roles";
import { staffUsername } from "@/lib/validation/account";

// A forgotten password, for an event's owner (docs/plans/stage-7-admin-console.md,
// 7c). The owner gives their event and username; if that is an owner of the
// event with a verified contact email, a 6-digit code goes to it. The code
// works for 10 minutes and 5 tries, only the newest one works, and a few can be
// asked for an hour. Whoever asks is told the same thing either way. Managers
// and door staff ask their owner, who resets them on the Accounts page.

export const CODE_MINUTES = 10;
export const MAX_TRIES = 5;
export const CODES_PER_HOUR = 3;
/**
 * Wrong codes an account may have in a day, across all its codes. After that no
 * code works until the day has passed (or the Admin resets it). With 6 digits
 * that leaves a guesser about 1 in 100,000 a day.
 */
export const WRONG_TRIES_PER_DAY = 10;
/** Codes the whole platform sends an hour, so this can't use up the email account. */
export const CODES_PER_HOUR_EVERYONE = 100;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set, so a reset code can't be made.");
  return value;
}

/** A keyed hash of the code, bound to the account and to this use of the key, so the table alone can't be used to guess it. */
export const codeHash = (userId: string, code: string) => createHmac("sha256", secret()).update(`owner-reset-code:v1:${userId}:${code}`).digest("hex");

/** Wrong tries on this account's codes in the last day. */
async function wrongTriesToday(userId: string): Promise<number> {
  const codes = await prisma.ownerResetCode.findMany({ where: { userId, createdAt: { gt: new Date(Date.now() - DAY) } }, select: { attempts: true, usedAt: true } });
  // A code that was used had its last try right; every other try was wrong.
  return codes.reduce((sum, c) => sum + c.attempts - (c.usedAt ? 1 : 0), 0);
}

/** The account that may be reset this way: an owner of this event, belonging to it, enabled, with a verified email. */
async function findResettableOwner(slug: string, name: string) {
  const event = await getEventBySlug(slug);
  if (!event) return null;
  const user = await prisma.user.findUnique({
    where: { username: staffUsername(slug, name) },
    select: {
      id: true,
      banned: true,
      ownerEventId: true,
      contactEmail: true,
      contactEmailVerified: true,
      displayUsername: true,
      memberships: { where: { eventId: event.id }, select: { role: true } },
    },
  });
  if (!user || user.banned || user.ownerEventId !== event.id) return null;
  if (!user.contactEmail || !user.contactEmailVerified) return null;
  if (user.memberships[0]?.role !== EVENT_ROLE.OWNER) return null;
  return { ...user, contactEmail: user.contactEmail, event };
}

export type RequestOutcome = "sent" | "not-eligible" | "too-many" | "locked" | "busy" | "send-failed";

function codeEmail(code: string, eventName: string, username: string) {
  const subject = `Your TheInvite code: ${code}`;
  const text = [
    `Someone asked to reset the password of ${username}, the owner of ${eventName} on TheInvite.`,
    `Your code is ${code}. It works for ${CODE_MINUTES} minutes.`,
    "If this wasn't you, you can ignore this email: your password hasn't changed.",
  ].join("\n\n");
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4ede4;font-family:Helvetica,Arial,sans-serif;color:#2a1a20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:100%;max-width:520px;background:#ffffff;border-radius:10px">
<tr><td style="padding:32px;font-size:15px;line-height:24px">
<p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#8a7a60">TheInvite</p>
<p style="margin:0 0 16px">Someone asked to reset the password of <strong>${e(username)}</strong>, the owner of ${e(eventName)}.</p>
<p style="margin:0 0 8px">Your code:</p>
<p style="margin:0 0 18px;font-family:Menlo,Consolas,monospace;font-size:32px;letter-spacing:8px;color:#660033"><strong>${e(code)}</strong></p>
<p style="margin:0 0 8px;font-size:13px;color:#6b5e63">It works for ${CODE_MINUTES} minutes.</p>
<p style="margin:0;font-size:13px;color:#6b5e63">If this wasn't you, you can ignore this email: your password hasn't changed.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/** Sends a code if this is an owner who can be reset this way. The outcome is for logs and tests, never shown. */
export async function requestResetCode(slug: string, name: string, { client }: { client?: EmailClient } = {}): Promise<RequestOutcome> {
  const owner = await findResettableOwner(slug, name);
  if (!owner) return "not-eligible";
  if ((await wrongTriesToday(owner.id)) >= WRONG_TRIES_PER_DAY) return "locked";
  if ((await prisma.ownerResetCode.count({ where: { createdAt: { gt: new Date(Date.now() - HOUR) } } })) >= CODES_PER_HOUR_EVERYONE) return "busy";

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // One request per account at a time, so a burst can't pass the hourly count together.
  const made = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`owner-reset:${owner.id}`}))`;
    const recent = await tx.ownerResetCode.count({ where: { userId: owner.id, createdAt: { gt: new Date(Date.now() - HOUR) } } });
    if (recent >= CODES_PER_HOUR) return null;
    // Old codes (past their time and a day) are dropped as new ones are made.
    await tx.ownerResetCode.deleteMany({ where: { userId: owner.id, expiresAt: { lt: new Date(Date.now() - DAY) } } });
    const now = new Date();
    return tx.ownerResetCode.create({
      data: { userId: owner.id, codeHash: codeHash(owner.id, code), createdAt: now, expiresAt: new Date(now.getTime() + CODE_MINUTES * 60 * 1000) },
    });
  });
  if (!made) return "too-many";

  try {
    await sendEmail(
      { to: owner.contactEmail, ...codeEmail(code, owner.event.name, owner.displayUsername ?? name) },
      `owner-reset/${owner.id}`,
      client ? { client } : {},
    );
    return "sent";
  } catch (error) {
    // Not sent: take the code back, so it neither counts nor stops an earlier code working.
    await prisma.ownerResetCode.delete({ where: { id: made.id } }).catch(() => {});
    console.error("Sending a reset code failed", error instanceof Error ? error.name : "unknown error");
    return "send-failed";
  }
}

export type ResetOutcome = { ok: true; userId: string } | { ok: false };

/**
 * Sets a new password with the newest code, if it is right, unused, in time and
 * not out of tries, and the account hasn't had too many wrong codes today. Each
 * try is counted before the code is compared, so a burst of guesses can't get
 * past the limit. Success signs the account out everywhere and ends every other
 * code, and emails the owner that their password changed.
 */
export async function resetWithCode(
  slug: string,
  name: string,
  code: string,
  newPassword: string,
  { client }: { client?: EmailClient } = {},
): Promise<ResetOutcome> {
  const owner = await findResettableOwner(slug, name);
  if (!owner) return { ok: false };
  if ((await wrongTriesToday(owner.id)) >= WRONG_TRIES_PER_DAY) return { ok: false };
  const latest = await prisma.ownerResetCode.findFirst({ where: { userId: owner.id }, orderBy: { createdAt: "desc" } });
  if (!latest) return { ok: false };

  // Take a try first: only then is the code compared.
  const { count: tried } = await prisma.ownerResetCode.updateMany({
    where: { id: latest.id, usedAt: null, attempts: { lt: MAX_TRIES }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  if (tried !== 1) return { ok: false };
  if (!timingSafeEqual(Buffer.from(latest.codeHash, "hex"), Buffer.from(codeHash(owner.id, code), "hex"))) return { ok: false };

  const hash = await hashPassword(newPassword);
  const done = await prisma.$transaction(async (tx) => {
    // Used once: a second request with the same code finds it used.
    const { count } = await tx.ownerResetCode.updateMany({
      where: { id: latest.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (count !== 1) return false;
    const updated = await tx.account.updateMany({ where: { userId: owner.id, providerId: "credential" }, data: { password: hash } });
    if (updated.count === 0) {
      await tx.account.create({ data: { id: randomUUID(), accountId: owner.id, providerId: "credential", userId: owner.id, password: hash } });
    }
    await tx.session.deleteMany({ where: { userId: owner.id } });
    await tx.ownerResetCode.deleteMany({ where: { userId: owner.id, id: { not: latest.id } } });
    return true;
  });
  if (!done) return { ok: false };

  // So a change they didn't make is noticed.
  await sendEmail(
    { to: owner.contactEmail, ...changedEmail(owner.event.name, owner.displayUsername ?? name) },
    `owner-reset-done/${owner.id}`,
    client ? { client } : {},
  ).catch((error) => console.error("Sending a password-changed email failed", error instanceof Error ? error.name : "unknown error"));
  return { ok: true, userId: owner.id };
}

function changedEmail(eventName: string, username: string) {
  const subject = "Your TheInvite password was changed";
  const text = [
    `The password of ${username}, the owner of ${eventName} on TheInvite, was just changed with a code sent to this address.`,
    "If that was you, there's nothing to do.",
    "If it wasn't, tell the TheInvite team who invited you straight away, so we can lock the account and help you back in.",
  ].join("\n\n");
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4ede4;font-family:Helvetica,Arial,sans-serif;color:#2a1a20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:100%;max-width:520px;background:#ffffff;border-radius:10px">
<tr><td style="padding:32px;font-size:15px;line-height:24px">
<p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#8a7a60">TheInvite</p>
<p style="margin:0 0 16px">The password of <strong>${e(username)}</strong>, the owner of ${e(eventName)}, was just changed with a code sent to this address.</p>
<p style="margin:0 0 8px">If that was you, there's nothing to do.</p>
<p style="margin:0">If it wasn't, tell the TheInvite team who invited you straight away, so we can lock the account and help you back in.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
