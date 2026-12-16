import "server-only";

import { randomUUID } from "node:crypto";

import { hashPassword } from "better-auth/crypto";

import { generatePassword } from "@/lib/data/platform";
import { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { PLATFORM_ROLE } from "@/lib/roles";
import { usernameSchema } from "@/lib/validation/account";

// The platform's own Admins (stage 7d), managed from the console. Callers check
// for an active platform Admin first. Nobody can disable themselves or the last
// active Admin, so the platform is never left without one. The seed
// (npm run db:seed:admin) still makes or restores one from the environment.

export type AdminAccount = { id: string; username: string; disabled: boolean; createdAt: Date; isYou: boolean };

export class PlatformAdminError extends Error {}

/** Every platform Admin, oldest first. */
export async function listAdmins(meId: string): Promise<AdminAccount[]> {
  const rows = await prisma.user.findMany({
    where: { role: PLATFORM_ROLE.SUPER_ADMIN },
    orderBy: { createdAt: "asc" },
    select: { id: true, displayUsername: true, username: true, name: true, banned: true, createdAt: true },
  });
  return rows.map((r) => ({ id: r.id, username: r.displayUsername ?? r.username ?? r.name, disabled: r.banned, createdAt: r.createdAt, isYou: r.id === meId }));
}

/** A new Admin with a plain username (no event) and a first password, returned once. */
export async function addAdmin(typed: string): Promise<{ id: string; password: string }> {
  const parsed = usernameSchema.safeParse(typed);
  if (!parsed.success) throw new PlatformAdminError(parsed.error.issues[0]?.message ?? "That username can't be used.");
  const name = parsed.data;
  const username = name.toLowerCase();
  const password = generatePassword();
  const id = randomUUID();
  try {
    await prisma.user.create({
      data: {
        id,
        name,
        email: `${username}@admin.invalid`,
        emailVerified: true,
        username,
        displayUsername: name,
        role: PLATFORM_ROLE.SUPER_ADMIN,
        accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(password) } },
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new PlatformAdminError("That username is already taken.");
    throw error;
  }
  return { id, password };
}

/**
 * A new password for another Admin (returned once); they're signed out
 * everywhere. Never your own: that would sign you out before you saw it, and
 * could leave nobody able to sign in. Null if not an Admin.
 */
export async function resetAdminPassword(id: string, meId: string): Promise<string | null> {
  if (id === meId) throw new PlatformAdminError("You can't reset your own password here. Another Admin can, or run npm run db:seed:admin.");
  const admin = await prisma.user.findFirst({ where: { id, role: PLATFORM_ROLE.SUPER_ADMIN }, select: { id: true } });
  if (!admin) return null;
  const password = generatePassword();
  const hash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.account.updateMany({ where: { userId: id, providerId: "credential" }, data: { password: hash } });
    if (count === 0) await tx.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash } });
    await tx.session.deleteMany({ where: { userId: id } });
  });
  return password;
}

/**
 * Disables (signing them out) or re-enables an Admin. Refused for yourself, and
 * for the last active Admin; checked under a lock, so two Admins disabling each
 * other at once can't leave none.
 */
export async function setAdminDisabled(id: string, disabled: boolean, meId: string): Promise<void> {
  if (disabled && id === meId) throw new PlatformAdminError("You can't disable your own account.");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform-admins'))`;
    // Checked again under the lock: an Admin disabled a moment ago can't act.
    const actor = await tx.user.count({ where: { id: meId, role: PLATFORM_ROLE.SUPER_ADMIN, banned: false } });
    if (actor !== 1) throw new PlatformAdminError("Your account can't do that any more.");
    const admin = await tx.user.findFirst({ where: { id, role: PLATFORM_ROLE.SUPER_ADMIN }, select: { id: true } });
    if (!admin) throw new PlatformAdminError("That account isn't an Admin.");
    // With yourself refused and the acting Admin checked above, someone active always
    // remains; this stays as a last guard should either rule ever change.
    if (disabled) {
      const others = await tx.user.count({ where: { role: PLATFORM_ROLE.SUPER_ADMIN, banned: false, id: { not: id } } });
      if (others === 0) throw new PlatformAdminError("That's the last active Admin, so it can't be disabled.");
    }
    await tx.user.update({ where: { id }, data: { banned: disabled, banReason: disabled ? "Disabled by an Admin" : null, banExpires: null } });
    if (disabled) await tx.session.deleteMany({ where: { userId: id } });
  });
}
