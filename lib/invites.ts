import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { sendEmail, type EmailClient } from "@/lib/email";
import type { OrganiserInvite, Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { routes } from "@/lib/routes";

// Invitations to sign up and make an event (docs/plans/stage-7-admin-console.md,
// 7b). The platform Admin sends one to an email address; the link in it carries
// a random token, of which only the SHA-256 is stored. Using it makes one event
// and verifies the email. Nothing here checks who is asking: callers check for
// the Admin (sending) or nothing (using a link, which is the secret itself).

/** How long a link works after it is sent. */
export const INVITE_DAYS = 14;

/** A new random token for a link: 32 bytes, URL-safe. */
function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Looks like a token we made: anything else is refused without a database read. */
export const isInviteToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

const expiry = (from: Date) => new Date(from.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);

/** The full sign-up link for a token, on this site's own address (BETTER_AUTH_URL). */
export function inviteUrl(token: string): string {
  const base = process.env.BETTER_AUTH_URL?.trim();
  if (!base) throw new Error("BETTER_AUTH_URL is not set, so an invite link can't be made.");
  return new URL(`${routes.signUp}?invite=${token}`, base).toString();
}

export type InviteState = "pending" | "used" | "cancelled" | "expired";
export function inviteState(invite: Pick<OrganiserInvite, "usedAt" | "cancelledAt" | "expiresAt">, now = new Date()): InviteState {
  if (invite.usedAt) return "used";
  if (invite.cancelledAt) return "cancelled";
  return invite.expiresAt <= now ? "expired" : "pending";
}

/** Still usable: not used, not cancelled, not expired. */
const usable = (now = new Date()): Prisma.OrganiserInviteWhereInput => ({ usedAt: null, cancelledAt: null, expiresAt: { gt: now } });

/** The invite a link opens, if it can still be used. */
export async function findUsableInvite(token: unknown): Promise<OrganiserInvite | null> {
  if (!isInviteToken(token)) return null;
  return prisma.organiserInvite.findFirst({ where: { tokenHash: hashToken(token), ...usable() } });
}

function inviteEmail(url: string) {
  const subject = "You're invited to create your event on TheInvite";
  const text = [
    "Hello,",
    "You've been invited to create your event on TheInvite: guests ask for an invitation, you approve them, and each gets an access card that is checked at the door.",
    `Create your event here (the link works for ${INVITE_DAYS} days, once):`,
    url,
    "If you weren't expecting this, you can ignore it.",
  ].join("\n\n");
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4ede4;font-family:Helvetica,Arial,sans-serif;color:#2a1a20">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:100%;max-width:520px;background:#ffffff;border-radius:10px">
<tr><td style="padding:32px 32px 28px;font-size:15px;line-height:24px">
<p style="margin:0 0 6px;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#8a7a60">TheInvite</p>
<p style="margin:0 0 18px;font-family:Georgia,serif;font-size:24px;line-height:30px;color:#660033">You're invited to create your event</p>
<p style="margin:0 0 22px">Guests ask for an invitation, you approve them, and each gets an access card that is checked at the door.</p>
<p style="margin:0 0 22px"><a href="${e(url)}" style="display:inline-block;background:#660033;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px">Create your event</a></p>
<p style="margin:0 0 6px;font-size:13px;color:#6b5e63">The link works for ${INVITE_DAYS} days, once. If the button doesn't work, copy this into your browser:</p>
<p style="margin:0 0 18px;font-size:13px;word-break:break-all"><a href="${e(url)}" style="color:#660033">${e(url)}</a></p>
<p style="margin:0;font-size:13px;color:#6b5e63">If you weren't expecting this, you can ignore it.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

export type SentInvite = { invite: OrganiserInvite; url: string; emailed: boolean };

/** Emails the link; a failure is reported, not thrown, so the Admin can pass the link on themselves. */
async function deliver(invite: OrganiserInvite, url: string, client?: EmailClient): Promise<boolean> {
  try {
    await sendEmail({ to: invite.email, ...inviteEmail(url) }, `organiser-invite/${invite.id}`, client ? { client } : {});
    return true;
  } catch (error) {
    console.error("Sending an invite failed", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}

/** Makes an invite for this email and sends it. The link is returned once, so the Admin can also copy it. */
export async function createInvite(email: string, sentById: string | null, { client }: { client?: EmailClient } = {}): Promise<SentInvite> {
  const token = newToken();
  // Built first: if the site's address is missing, nothing is saved that nobody could open.
  const url = inviteUrl(token);
  const now = new Date();
  const invite = await prisma.organiserInvite.create({
    data: { email: email.trim().toLowerCase(), tokenHash: hashToken(token), sentById, sentAt: now, expiresAt: expiry(now) },
  });
  return { invite, url, emailed: await deliver(invite, url, client) };
}

/** A new link for an invite that hasn't been used or cancelled (the old link stops working), sent again. */
export async function resendInvite(id: string, { client }: { client?: EmailClient } = {}): Promise<SentInvite | null> {
  const token = newToken();
  const url = inviteUrl(token);
  const now = new Date();
  const { count } = await prisma.organiserInvite.updateMany({
    where: { id, usedAt: null, cancelledAt: null },
    data: { tokenHash: hashToken(token), sentAt: now, expiresAt: expiry(now) },
  });
  if (count !== 1) return null;
  const invite = await prisma.organiserInvite.findUniqueOrThrow({ where: { id } });
  return { invite, url, emailed: await deliver(invite, url, client) };
}

/** Stops an unused invite's link working. */
export async function cancelInvite(id: string): Promise<boolean> {
  const { count } = await prisma.organiserInvite.updateMany({ where: { id, usedAt: null, cancelledAt: null }, data: { cancelledAt: new Date() } });
  return count === 1;
}

export type InviteRow = Pick<OrganiserInvite, "id" | "email" | "sentAt" | "expiresAt" | "usedAt" | "cancelledAt"> & {
  state: InviteState;
  event: { id: string; name: string; slug: string } | null;
};

/** How many invites the page lists. */
export const INVITE_LIST_LIMIT = 500;

/** Whether this address already has a link that works (so sending another makes two). */
export async function hasPendingInvite(email: string): Promise<boolean> {
  return (await prisma.organiserInvite.count({ where: { email: email.trim().toLowerCase(), ...usable() } })) > 0;
}

/** The newest invites (at most INVITE_LIST_LIMIT), with the event each made. */
export async function listInvites(): Promise<InviteRow[]> {
  const rows = await prisma.organiserInvite.findMany({
    orderBy: { createdAt: "desc" },
    take: INVITE_LIST_LIMIT,
    select: { id: true, email: true, sentAt: true, expiresAt: true, usedAt: true, cancelledAt: true, event: { select: { id: true, name: true, slug: true } } },
  });
  const now = new Date();
  return rows.map((row) => ({ ...row, state: inviteState(row, now) }));
}

/**
 * Marks the invite used for this event, inside the sign-up's transaction. Only
 * one sign-up can use it, and only with the link it was opened with: a second
 * sign-up, an expired or cancelled invite, or a link replaced by "Send again"
 * meanwhile, gets false and its transaction must be undone.
 */
export async function consumeInvite(
  tx: Prisma.TransactionClient,
  invite: Pick<OrganiserInvite, "id" | "tokenHash">,
  eventId: string,
): Promise<boolean> {
  const { count } = await tx.organiserInvite.updateMany({
    where: { id: invite.id, tokenHash: invite.tokenHash, ...usable() },
    data: { usedAt: new Date(), eventId },
  });
  return count === 1;
}

/** Deletes an invite that ran out or was cancelled (a waiting or used one stays). */
export async function deleteInvite(id: string): Promise<boolean> {
  const { count } = await prisma.organiserInvite.deleteMany({
    where: { id, usedAt: null, OR: [{ cancelledAt: { not: null } }, { expiresAt: { lte: new Date() } }] },
  });
  return count === 1;
}
